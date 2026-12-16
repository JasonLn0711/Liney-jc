// Store only a 256-bit JC key. Never accept secrets on the command line.
#include <libsecret/secret.h>
#include <stdio.h>
#include <string.h>

static const SecretSchema schema = {
    .name = "io.github.jasonln0711.LineyJC.Session",
    .flags = SECRET_SCHEMA_NONE,
    .attributes = {{"profile", SECRET_SCHEMA_ATTRIBUTE_STRING}, {NULL, 0}}
};

static gboolean valid_key(const char *key) {
    return g_regex_match_simple("^[a-zA-Z0-9+/]{43}=\\z", key, 0, 0);
}

int main(int argc, char **argv) {
    if (argc != 2 && argc != 4) return 2;
    g_autoptr(GError) error = NULL;
    g_autoptr(SecretService) service = secret_service_get_sync(SECRET_SERVICE_OPEN_SESSION, NULL, &error);
    if (!service) return 3;
    g_autoptr(SecretCollection) collection = secret_collection_for_alias_sync(
        service, SECRET_COLLECTION_DEFAULT, SECRET_COLLECTION_NONE, NULL, &error);
    // No implicit unlock dialogs during startup or retries.
    if (!collection || secret_collection_get_locked(collection)) return 3;
    if (argc == 2 && !strcmp(argv[1], "--liney-keyring-probe")) {
        puts("{\"available\":true}");
        return 0;
    }
    if (argc != 4 || strcmp(argv[2], "--kind") ||
        !g_regex_match_simple("^liney:liney-jc[-a-z0-9]*:(session|data)-key\\z", argv[3], 0, 0)) return 2;
    const char *profile = argv[3];
    if (!strcmp(argv[1], "--liney-keyring-get")) {
        gchar *key = secret_password_lookup_sync(&schema, NULL, &error, "profile", profile, NULL);
        if (error) return 4;
        if (!key) puts("{\"available\":true,\"value\":null}");
        else {
            gboolean valid = valid_key(key);
            if (valid) printf("{\"available\":true,\"value\":\"%s\"}\n", key);
            secret_password_free(key);
            if (!valid) return 4;
        }
    } else if (!strcmp(argv[1], "--liney-keyring-set")) {
        char key[46] = {0};
        if (fread(key, 1, sizeof(key)-1, stdin) != 44 || !valid_key(key)) return 2;
        gboolean stored = secret_password_store_sync(&schema, SECRET_COLLECTION_DEFAULT,
            strstr(profile, ":data-key") ? "Liney JC data key" : "Liney JC session key", key, NULL, &error, "profile", profile, NULL);
        secret_password_wipe(key);
        if (!stored || error) return 4;
    } else if (!strcmp(argv[1], "--liney-keyring-clear")) {
        secret_password_clear_sync(&schema, NULL, &error, "profile", profile, NULL);
        if (error) return 4;
    } else return 2;
    return 0;
}
