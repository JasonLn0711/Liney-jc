// One-shot encoder for explicitly selected cached images. No paths or credentials.
// The seccomp allowlist is installed before reading even the first input byte.
#include <errno.h>
#include <fcntl.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#include <sys/prctl.h>
#include <sys/resource.h>
#include <sys/socket.h>
#include <seccomp.h>
#include <png.h>
#include <jpeglib.h>
#include <zlib.h>

#define INPUT_MAX (4u * 1024 * 1024)
#define OUTPUT_MAX (1024u * 1024)
#define REQUIRE(x) do { if (!(x)) _exit(2); } while (0)

static unsigned char input[INPUT_MAX + 1], output[OUTPUT_MAX];
static size_t used;
static unsigned int orientation;

static void restrict_process(void) {
    struct rlimit mem = {128u << 20, 128u << 20}, cpu = {4,4}, core = {0,0};
    REQUIRE(!setrlimit(RLIMIT_AS, &mem) && !setrlimit(RLIMIT_CPU, &cpu) &&
            !setrlimit(RLIMIT_CORE, &core));
    REQUIRE(!prctl(PR_SET_DUMPABLE, 0) && !prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0));
    scmp_filter_ctx ctx = seccomp_init(SCMP_ACT_ERRNO(EPERM));
    REQUIRE(ctx);
    int allow[] = { SCMP_SYS(exit), SCMP_SYS(exit_group), SCMP_SYS(rt_sigreturn),
        SCMP_SYS(brk), SCMP_SYS(mmap), SCMP_SYS(munmap), SCMP_SYS(mremap),
        SCMP_SYS(madvise), SCMP_SYS(futex), SCMP_SYS(clock_gettime) };
    for (size_t i=0; i<sizeof(allow)/sizeof(allow[0]); i++)
        REQUIRE(!seccomp_rule_add(ctx, SCMP_ACT_ALLOW, allow[i], 0));
    REQUIRE(!seccomp_rule_add(ctx, SCMP_ACT_ALLOW, SCMP_SYS(read), 1, SCMP_A0(SCMP_CMP_EQ,0)));
    REQUIRE(!seccomp_rule_add(ctx, SCMP_ACT_ALLOW, SCMP_SYS(write), 1, SCMP_A0(SCMP_CMP_EQ,1)));
    REQUIRE(!seccomp_load(ctx));
    seccomp_release(ctx);
}

static uint16_t u16(const unsigned char *p, int little) {
    return (uint16_t)(little ? p[0]+(p[1]<<8) : p[1]+(p[0]<<8));
}
static uint32_t u32(const unsigned char *p, int little) {
    uint32_t a=u16(p,little), b=u16(p+2,little);
    return little ? a+(b<<16) : b+(a<<16);
}
// Only interpret the orientation tag in IFD0. Never follow thumbnails or GPS links.
static void read_orientation(const unsigned char *p, size_t n) {
    REQUIRE(n>=8 && ((!memcmp(p,"II",2)) || (!memcmp(p,"MM",2))));
    int le=p[0]=='I';
    REQUIRE(u16(p+2,le)==42);
    size_t offset=u32(p+4,le);
    REQUIRE(offset>=8 && offset<=n-2);
    size_t entries=u16(p+offset,le);
    REQUIRE(entries<1024 && entries<=(n-offset-2)/12);
    for(size_t i=0;i<entries;i++) {
        const unsigned char *item=p+offset+2+12*i;
        if(u16(item,le)!=274) continue;
        REQUIRE(!orientation && u16(item+2,le)==3 && u32(item+4,le)==1);
        orientation=u16(item+8,le);
        REQUIRE(orientation>=1 && orientation<=8);
    }
}

static void dimensions(size_t w, size_t h) {
    REQUIRE(w && h && w<=4096 && h<=4096 && w*h<=8388608);
}
static void jpeg_fail(j_common_ptr unused) { (void)unused; _exit(2); }
static void jpeg_notice(j_common_ptr unused, int level) { (void)unused; REQUIRE(level>=0); }
static unsigned char *decode_jpeg(size_t n, unsigned int *w, unsigned int *h) {
    struct jpeg_decompress_struct c={0};
    struct jpeg_error_mgr err;
    c.err=jpeg_std_error(&err);
    err.error_exit=jpeg_fail;
    err.emit_message=jpeg_notice;
    jpeg_create_decompress(&c);
    jpeg_mem_src(&c,input,n);
    jpeg_save_markers(&c,JPEG_APP0+1,65535);
    jpeg_save_markers(&c,JPEG_APP0+2,65535);
    REQUIRE(jpeg_read_header(&c,TRUE)==JPEG_HEADER_OK);
    *w=c.image_width; *h=c.image_height;
    dimensions(*w,*h);
    for(jpeg_saved_marker_ptr p=c.marker_list;p;p=p->next) {
        if(p->data_length>=6 && !memcmp(p->data,"Exif\0\0",6))
            read_orientation(p->data+6,p->data_length-6);
        REQUIRE(p->data_length<4 || memcmp(p->data,"MPF\0",4)!=0);
    }
    c.out_color_space=JCS_RGB;
    REQUIRE(jpeg_start_decompress(&c) && c.output_components==3 &&
            c.output_width==*w && c.output_height==*h);
    unsigned char *pixels=malloc((size_t)*w * *h * 3);
    REQUIRE(pixels);
    while(c.output_scanline<c.output_height) {
        JSAMPROW row=pixels+(size_t)c.output_scanline * *w * 3;
        REQUIRE(jpeg_read_scanlines(&c,&row,1)==1);
    }
    REQUIRE(jpeg_finish_decompress(&c) && !c.src->bytes_in_buffer);
    jpeg_destroy_decompress(&c);
    return pixels;
}
static unsigned char *decode_png(size_t n, unsigned int *w, unsigned int *h) {
    REQUIRE(n>=33 && !png_sig_cmp(input,0,8) && !memcmp(input+12,"IHDR",4));
    dimensions(u32(input+16,0),u32(input+20,0));
    // Validate the entire stream, including ancillary chunks, before decoding.
    size_t pos=8, chunks=0;
    int ended=0;
    while(pos+12<=n) {
        size_t len=u32(input+pos,0);
        REQUIRE(len<=n-pos-12 && ++chunks<=4096);
        const unsigned char *type=input+pos+4;
        REQUIRE(crc32(0,type,len+4)==u32(type+4+len,0));
        REQUIRE(memcmp(type,"acTL",4) && memcmp(type,"fcTL",4) && memcmp(type,"fdAT",4));
        if(!memcmp(type,"eXIf",4))read_orientation(type+4,len);
        pos+=len+12;
        if(!memcmp(type,"IEND",4)){ REQUIRE(!len); ended=1; break; }
    }
    REQUIRE(ended && pos==n);
    png_image image={0};
    image.version=PNG_IMAGE_VERSION;
    REQUIRE(png_image_begin_read_from_memory(&image,input,n));
    *w=image.width; *h=image.height;
    dimensions(*w,*h);
    image.format=PNG_FORMAT_RGB;
    unsigned char *pixels=malloc(PNG_IMAGE_SIZE(image));
    REQUIRE(pixels);
    // Opaque white background also removes invisible RGB data under alpha.
    png_color bg={255,255,255};
    REQUIRE(png_image_finish_read(&image,&bg,pixels,0,NULL) && !image.warning_or_error);
    png_image_free(&image);
    return pixels;
}

static void append(png_structp png, png_bytep buf, png_size_t n) {
    (void)png;
    REQUIRE(n<=OUTPUT_MAX-used);
    memcpy(output+used,buf,n);
    used+=n;
}
static void flush(png_structp png) { (void)png; }
static void png_fail(png_structp png, const char *s) { (void)png;(void)s;_exit(2); }
static void encode(const unsigned char *pixels, unsigned int w, unsigned int h) {
    unsigned int width=orientation>=5?h:w, height=orientation>=5?w:h;
    unsigned int scale=width>height?width:height;
    if(scale<1280)scale=1280;
    unsigned int dw=width*1280/scale, dh=height*1280/scale;
    if(!dw)dw=1;
    if(!dh)dh=1;
    png_structp png=png_create_write_struct(PNG_LIBPNG_VER_STRING,NULL,png_fail,png_fail);
    REQUIRE(png);
    png_infop info=png_create_info_struct(png);
    REQUIRE(info);
    png_set_write_fn(png,NULL,append,flush);
    png_set_IHDR(png,info,dw,dh,8,PNG_COLOR_TYPE_RGB,PNG_INTERLACE_NONE,
                 PNG_COMPRESSION_TYPE_DEFAULT,PNG_FILTER_TYPE_DEFAULT);
    png_write_info(png,info);
    unsigned char line[1280*3];
    for(unsigned int y=0;y<dh;y++) {
        for(unsigned int x=0;x<dw;x++) {
            // Box filter in oriented coordinates, bounded to the original pixels.
            unsigned int sum[3]={0}, count=0;
            for(unsigned int v=y*height/dh;v<(y+1)*height/dh;v++) {
                for(unsigned int u=x*width/dw;u<(x+1)*width/dw;u++) {
                    unsigned int sx=orientation>=5?v:u, sy=orientation>=5?u:v;
                    if(orientation==2||orientation==3||orientation==7||orientation==8)sx=w-1-sx;
                    if(orientation==3||orientation==4||orientation==6||orientation==7)sy=h-1-sy;
                    for(unsigned int i=0;i<3;i++)sum[i]+=pixels[(sy*w+sx)*3+i];
                    count++;
                }
            }
            for(unsigned int i=0;i<3;i++)line[x*3+i]=(sum[i]+count/2)/count;
        }
        png_write_row(png,line);
    }
    png_write_end(png,NULL);
    png_destroy_write_struct(&png,&info);
}
int main(int argc, char **argv) {
    restrict_process();
    if(argc==2 && !strcmp(argv[1],"--check")) {
        REQUIRE(open("/dev/null", O_RDONLY)<0 && errno==EPERM);
        REQUIRE(socket(AF_INET, SOCK_STREAM, 0)<0 && errno==EPERM);
        _exit(0);
    }
    REQUIRE(argc==1);
    size_t n=0;
    for(;;) {
        ssize_t nr=read(0,input+n,sizeof(input)-n);
        REQUIRE(nr>=0);
        if(!nr)break;
        n+=(size_t)nr;
        REQUIRE(n<=INPUT_MAX);
    }
    REQUIRE(n>=8);
    unsigned int w,h;
    const unsigned char *pixels=(input[0]==0xff && input[1]==0xd8)?
        decode_jpeg(n,&w,&h):decode_png(n,&w,&h);
    encode(pixels,w,h);
    for(size_t i=0;i<used;) {
        ssize_t sent=write(1,output+i,used-i);
        REQUIRE(sent>0);
        i+=(size_t)sent;
    }
    _exit(0);
}
