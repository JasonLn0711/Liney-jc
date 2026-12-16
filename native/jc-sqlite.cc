// Internal synchronous engine binding. Static SQL comes from the repository.
// No key SQL, extension loading, global connection, async JS or renderer API.
#include <node_api.h>
#include "sqlite3.h"
#include <memory>
#include <string>
#include <cmath>

namespace {
struct Connection {
    sqlite3 *db = nullptr;
    ~Connection() { if (db) sqlite3_close_v2(db); }
};
void finalize(napi_env, void *p, void *) { delete static_cast<Connection *>(p); }
void check(bool ok) { if (!ok) throw 1; }
void js(napi_status rc) { check(rc == napi_ok); }
std::string text(napi_env env, napi_value arg) {
    size_t n;
    js(napi_get_value_string_utf8(env, arg, nullptr, 0, &n));
    std::string s(n, '\0');
    js(napi_get_value_string_utf8(env, arg, s.data(), n + 1, &n));
    return s;
}
napi_value number(napi_env env, double n) {
    napi_value value;
    js(napi_create_double(env, n, &value));
    return value;
}
void bind(napi_env env, sqlite3_stmt *stmt, int i, napi_value v) {
    napi_valuetype type;
    js(napi_typeof(env, v, &type));
    int rc;
    if (type == napi_string) {
        auto str = text(env, v);
        rc = sqlite3_bind_text64(stmt, i, str.data(), str.size(), SQLITE_TRANSIENT, SQLITE_UTF8);
    } else if (type == napi_number) {
        double n;
        js(napi_get_value_double(env, v, &n));
        if (std::isfinite(n) && std::floor(n) == n && std::abs(n) <= 9007199254740991.)
            rc = sqlite3_bind_int64(stmt, i, static_cast<sqlite3_int64>(n));
        else rc = sqlite3_bind_double(stmt, i, n);
    } else if (type == napi_null || type == napi_undefined) {
        rc = sqlite3_bind_null(stmt, i);
    } else throw 1;
    check(rc == SQLITE_OK);
}
napi_value row(napi_env env, sqlite3_stmt *stmt) {
    napi_value out;
    js(napi_create_object(env, &out));
    for (int c = 0; c < sqlite3_column_count(stmt); ++c) {
        napi_value v;
        switch (sqlite3_column_type(stmt, c)) {
        case SQLITE_NULL: js(napi_get_null(env, &v)); break;
        case SQLITE_FLOAT: case SQLITE_INTEGER:
            v = number(env, sqlite3_column_double(stmt, c)); break;
        case SQLITE_TEXT: {
            const char *p = reinterpret_cast<const char *>(sqlite3_column_text(stmt, c));
            check(p != nullptr);
            js(napi_create_string_utf8(env, p, sqlite3_column_bytes(stmt, c), &v));
            break;
        }
        default: throw 1;
        }
        const char *name = sqlite3_column_name(stmt, c);
        check(name != nullptr);
        js(napi_set_named_property(env, out, name, v));
    }
    return out;
}
// call(operation, handle|null, sqlOrPath, argumentsOrKey)
napi_value call(napi_env env, napi_callback_info info) {
    try {
        size_t argc = 4;
        napi_value args[4], result;
        js(napi_get_cb_info(env, info, &argc, args, nullptr, nullptr));
        check(argc == 4);
        auto op = text(env, args[0]);
        auto sql = text(env, args[2]);
        check(sql.find('\0') == std::string::npos);
        if (op == "open") {
            void *key;
            size_t len;
            js(napi_get_buffer_info(env, args[3], &key, &len));
            check(len == 32 && key);
            auto owner = std::make_unique<Connection>();
            check(sqlite3_open_v2(sql.c_str(), &owner->db, SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE |
                  SQLITE_OPEN_NOFOLLOW | SQLITE_OPEN_PRIVATECACHE, nullptr) == SQLITE_OK);
            check(sqlite3_key(owner->db, key, 32) == SQLITE_OK);
            check(sqlite3_db_config(owner->db, SQLITE_DBCONFIG_DEFENSIVE, 1, nullptr) == SQLITE_OK);
            check(sqlite3_exec(owner->db, "PRAGMA temp_store=MEMORY; SELECT count(*) FROM sqlite_schema",
                               nullptr, nullptr, nullptr) == SQLITE_OK);
            js(napi_create_external(env, owner.get(), finalize, nullptr, &result));
            owner.release();
            return result;
        }
        void *p;
        js(napi_get_value_external(env, args[1], &p));
        auto owner = static_cast<Connection *>(p);
        check(owner && owner->db);
        auto db = owner->db;
        js(napi_get_undefined(env, &result));
        if (op == "close") {
            check(sqlite3_close(db) == SQLITE_OK);
            owner->db = nullptr;
        } else if (op == "exec") {
            check(sqlite3_exec(db, sql.c_str(), nullptr, nullptr, nullptr) == SQLITE_OK);
        } else {
            sqlite3_stmt *stmt = nullptr;
            int rc = sqlite3_prepare_v2(db, sql.c_str(), -1, &stmt, nullptr);
            std::unique_ptr<sqlite3_stmt, decltype(&sqlite3_finalize)> guard(stmt, sqlite3_finalize);
            check(rc == SQLITE_OK && stmt);
            uint32_t count;
            js(napi_get_array_length(env, args[3], &count));
            check(count == static_cast<uint32_t>(sqlite3_bind_parameter_count(stmt)));
            for (uint32_t i = 0; i < count; ++i) {
                napi_value v;
                js(napi_get_element(env, args[3], i, &v));
                bind(env, stmt, i+1, v);
            }
            if (op == "all") js(napi_create_array(env, &result));
            uint32_t index = 0;
            while ((rc = sqlite3_step(stmt)) == SQLITE_ROW) {
                if (op == "get") return row(env, stmt);
                if (op == "all") js(napi_set_element(env, result, index++, row(env, stmt)));
            }
            check(rc == SQLITE_DONE);
            if (op == "run") {
                js(napi_create_object(env, &result));
                js(napi_set_named_property(env, result, "changes", number(env, sqlite3_changes(db))));
            }
        }
        return result;
    } catch (...) {
        napi_throw_error(env, "JC_DATABASE", "Encrypted SQLite operation failed");
        return nullptr;
    }
}
napi_value init(napi_env env, napi_value exports) {
    napi_value fn;
    if (napi_create_function(env, "call", NAPI_AUTO_LENGTH, call, nullptr, &fn) != napi_ok ||
        napi_set_named_property(env, exports, "call", fn) != napi_ok) return nullptr;
    return exports;
}
}
NAPI_MODULE(jc_sqlite, init)
