#pragma once

// Internal minimal JSON DOM, parser and writer for jmremote-client.
//
// This header lives in src/ on purpose: it is NOT part of the public API and must never be
// included from include/jmremote/*. Plugins such as Synth-80 link nlohmann/json; keeping our
// own tiny implementation private (namespace jmremote::detail, no vendored library) avoids
// ODR / version clashes.
//
// Parser (RFC 8259, strict):
//   - objects, arrays, strings, numbers, true / false / null; exactly one value per document,
//     surrounded only by JSON whitespace (space, \t, \n, \r). Trailing garbage is rejected.
//   - strings: all escapes (\" \\ \/ \b \f \n \r \t \uXXXX). \uXXXX is decoded to UTF-8 and
//     surrogate pairs are combined; lone surrogates are rejected. Unescaped control characters
//     (< 0x20) are rejected. Raw (unescaped) bytes must be well-formed UTF-8 (no overlongs,
//     no UTF-8-encoded surrogates, nothing above U+10FFFF). A byte-order mark is not accepted.
//   - numbers: the JSON grammar is checked by hand (no leading '+', no leading zeros, no
//     '.5' / '5.' forms, no NaN / Infinity / hex), then converted with an std::istringstream
//     imbued with std::locale::classic(), so the result never depends on the global C or C++
//     locale (strtod / atof / printf follow LC_NUMERIC and are not used). Values too large
//     for a double are rejected; values too small become (signed) zero.
//   - limits: documents larger than maxBytes (default 512 KiB) or nested deeper than maxDepth
//     arrays/objects (default 32; the outermost object/array is depth 1) are rejected.
//   - duplicate keys: an object that contains the same key twice (compared after unescaping)
//     makes the whole document invalid. Different parsers resolve duplicates differently
//     (first wins / last wins), which is a classic source of parser-differential bugs, so we
//     refuse to guess.
//
// Writer:
//   - compact output (no whitespace), object members in insertion order.
//   - strings: '"', '\\' and control characters are escaped (\b \f \n \r \t, otherwise
//     \u00XX); everything else is written as raw UTF-8. Ill-formed UTF-8 in the input is
//     replaced with U+FFFD so the output is always valid UTF-8 (a WebSocket text frame with
//     invalid UTF-8 is a protocol error).
//   - numbers: locale-independent; the shortest of 15/16/17 significant digits that parses
//     back to exactly the same double (max_digits10 = 17 is always enough). NaN / Infinity
//     cannot be represented in JSON: serialization fails instead of emitting them.

#include <cstddef>
#include <cstdint>
#include <optional>
#include <string>
#include <string_view>
#include <utility>
#include <vector>

namespace jmremote {
namespace detail {

constexpr std::size_t kJsonMaxBytes = 512u * 1024u;
constexpr int kJsonMaxDepth = 32;

class JsonValue {
public:
    enum class Type : uint8_t { Null, Bool, Number, String, Array, Object };
    using Array = std::vector<JsonValue>;
    using Member = std::pair<std::string, JsonValue>;
    using Object = std::vector<Member>;

    JsonValue() = default; // null

    static JsonValue makeNull() { return JsonValue(); }
    static JsonValue makeBool(bool b) {
        JsonValue v;
        v.type_ = Type::Bool;
        v.bool_ = b;
        return v;
    }
    static JsonValue makeNumber(double d) {
        JsonValue v;
        v.type_ = Type::Number;
        v.number_ = d;
        return v;
    }
    static JsonValue makeString(std::string s) {
        JsonValue v;
        v.type_ = Type::String;
        v.string_ = std::move(s);
        return v;
    }
    static JsonValue makeArray() {
        JsonValue v;
        v.type_ = Type::Array;
        return v;
    }
    static JsonValue makeObject() {
        JsonValue v;
        v.type_ = Type::Object;
        return v;
    }

    Type type() const { return type_; }
    bool isNull() const { return type_ == Type::Null; }
    bool isBool() const { return type_ == Type::Bool; }
    bool isNumber() const { return type_ == Type::Number; }
    bool isString() const { return type_ == Type::String; }
    bool isArray() const { return type_ == Type::Array; }
    bool isObject() const { return type_ == Type::Object; }

    // Accessors return a neutral value when the type does not match.
    bool asBool() const { return type_ == Type::Bool && bool_; }
    double asNumber() const { return type_ == Type::Number ? number_ : 0.0; }
    const std::string& asString() const { return string_; }
    const Array& items() const { return array_; }
    const Object& members() const { return object_; }

    /// Object member lookup; nullptr if this is not an object or the key is absent.
    const JsonValue* find(std::string_view key) const;

    /// Array append (the value must be an array).
    JsonValue& push(JsonValue v);
    /// Object member append (the value must be an object). Builders call this with unique keys;
    /// a repeated key replaces the earlier value so the output never contains duplicates.
    JsonValue& set(std::string key, JsonValue v);

    // Parser-internal mutable access.
    Array& mutableItems() { return array_; }
    Object& mutableMembers() { return object_; }

private:
    Type type_ = Type::Null;
    bool bool_ = false;
    double number_ = 0.0;
    std::string string_;
    Array array_;
    Object object_;
};

struct JsonParseLimits {
    std::size_t maxBytes = kJsonMaxBytes;
    int maxDepth = kJsonMaxDepth;
};

/// Parses one complete JSON document. Returns nullopt on any error; if errorOut is given it
/// receives a short human-readable reason (for diagnostics and tests only).
std::optional<JsonValue> parseJson(std::string_view text,
                                   const JsonParseLimits& limits = JsonParseLimits{},
                                   std::string* errorOut = nullptr);

/// Serializes compactly. Returns false (out is unspecified) if the value contains a
/// non-finite number.
bool serializeJson(const JsonValue& value, std::string& out);
std::optional<std::string> toJsonText(const JsonValue& value);

/// Appends s as escaped JSON string contents (without the surrounding quotes).
void appendJsonEscaped(std::string& out, std::string_view s);

/// Replaces ill-formed UTF-8 sequences with U+FFFD.
std::string sanitizeUtf8(std::string_view s);

/// Number of Unicode code points in well-formed UTF-8 (each ill-formed byte counts as one).
std::size_t utf8Length(std::string_view s);

/// Truncates well-formed UTF-8 to at most maxCodePoints code points (never splits a sequence).
std::string truncateUtf8(std::string_view s, std::size_t maxCodePoints);

/// Locale-independent conversions used by the parser and writer (exposed for tests).
std::optional<double> parseJsonNumberToken(std::string_view token); // token must be a full JSON number
std::optional<std::string> formatJsonNumber(double d);              // nullopt for NaN / Infinity

/// Structural equality: objects compare as unordered key sets, arrays in order, numbers as
/// doubles. Used by tests to compare encoder output against fixtures.
bool jsonEquals(const JsonValue& a, const JsonValue& b);

} // namespace detail
} // namespace jmremote
