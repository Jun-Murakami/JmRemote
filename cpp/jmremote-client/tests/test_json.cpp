// Unit tests for the internal JSON parser / writer (src/Json.h).

#include "Json.h"
#include "TestHarness.h"
#include "TestLocale.h"

#include "jmremote/Types.h"

#include <cfloat>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <limits>
#include <random>
#include <sstream>
#include <string>

using jmremote::detail::JsonParseLimits;
using jmremote::detail::JsonValue;
using jmremote::detail::formatJsonNumber;
using jmremote::detail::kJsonMaxBytes;
using jmremote::detail::kJsonMaxDepth;
using jmremote::detail::parseJson;
using jmremote::detail::parseJsonNumberToken;
using jmremote::detail::toJsonText;

namespace {

bool accepts(const std::string& text) { return parseJson(text).has_value(); }

bool rejects(const std::string& text) {
    std::string error;
    const bool rejected = !parseJson(text, JsonParseLimits{}, &error).has_value();
    if (rejected && error.empty()) {
        ::testharness::reportFailure(__FILE__, __LINE__, "rejection without an error message: " + text);
    }
    return rejected;
}

std::optional<std::string> parseString(const std::string& jsonText) {
    auto v = parseJson(jsonText);
    if (!v || !v->isString()) return std::nullopt;
    return v->asString();
}

std::optional<double> parseNumber(const std::string& jsonText) {
    auto v = parseJson(jsonText);
    if (!v || !v->isNumber()) return std::nullopt;
    return v->asNumber();
}

bool sameBits(double a, double b) { return std::memcmp(&a, &b, sizeof(double)) == 0; }

std::string nestedArrays(int depth) { return std::string(static_cast<size_t>(depth), '[') + std::string(static_cast<size_t>(depth), ']'); }

std::string nestedObjects(int depth) {
    std::string s;
    for (int i = 0; i < depth; ++i) s += "{\"a\":";
    s += "1";
    for (int i = 0; i < depth; ++i) s += "}";
    return s;
}

} // namespace

// ---- structure -------------------------------------------------------------------------------

TEST_CASE(parses_all_value_types) {
    const auto v = parseJson(R"({"o":{"k":[1,-2.5,"s",true,false,null,{},[]]},"e":""})");
    REQUIRE(v.has_value());
    REQUIRE(v->isObject());
    REQUIRE(v->members().size() == 2u);
    CHECK_EQ(v->members()[0].first, std::string("o")); // insertion order preserved
    const JsonValue* arr = v->find("o") ? v->find("o")->find("k") : nullptr;
    REQUIRE(arr != nullptr && arr->isArray());
    REQUIRE(arr->items().size() == 8u);
    CHECK_EQ(arr->items()[0].asNumber(), 1.0);
    CHECK_EQ(arr->items()[1].asNumber(), -2.5);
    CHECK_EQ(arr->items()[2].asString(), std::string("s"));
    CHECK(arr->items()[3].isBool() && arr->items()[3].asBool());
    CHECK(arr->items()[4].isBool() && !arr->items()[4].asBool());
    CHECK(arr->items()[5].isNull());
    CHECK(arr->items()[6].isObject() && arr->items()[6].members().empty());
    CHECK(arr->items()[7].isArray() && arr->items()[7].items().empty());
    CHECK(v->find("e") != nullptr && v->find("e")->asString().empty());
    CHECK(v->find("missing") == nullptr);
    CHECK(arr->find("x") == nullptr); // find on a non-object
}

TEST_CASE(accepts_scalars_and_json_whitespace) {
    CHECK(accepts("1"));
    CHECK(accepts("\"x\""));
    CHECK(accepts("null"));
    CHECK(accepts(" \t\r\n{ \"a\" : [ 1 , 2 ] }\n\r\t "));
}

TEST_CASE(rejects_malformed_structure) {
    const char* const bad[] = {
        "", " ", "{", "}", "[", "]", "[1,]", "[,1]", "[1 2]", "{,}", "{\"a\":1,}", "{\"a\" 1}",
        "{\"a\":}", "{a:1}", "{'a':1}", "{\"a\":1 \"b\":2}", "{\"a\":1;\"b\":2}", "{}{}", "{}x",
        "[] []", "// c\n{}", "{} // c", "/* c */ {}", "tru", "True", "nul", "nulls", "falsey",
        "undefined", "\xEF\xBB\xBF{}", "\f{}", "\v{}", "{}\f", "\xC2\xA0{}",
    };
    for (const char* text : bad) CHECK_MSG(rejects(text), std::string("accepted: ") + text);
    CHECK(rejects(std::string("{}\0", 3))); // embedded NUL after the value
}

// ---- strings ---------------------------------------------------------------------------------

TEST_CASE(decodes_all_escapes) {
    CHECK_EQ(parseString(R"("\"\\\/\b\f\n\r\t")").value_or("?"), std::string("\"\\/\b\f\n\r\t"));
    // \u escapes in BMP (lower- and uppercase hex), and a surrogate pair -> 4-byte UTF-8.
    CHECK_EQ(parseString(R"("\u0041\u00e9\u00E9\u65e5\uFFFD\ud83c\udfa7")").value_or("?"),
             std::string("A\xC3\xA9\xC3\xA9\xE6\x97\xA5\xEF\xBF\xBD\xF0\x9F\x8E\xA7"));
    // U+10FFFF, the largest code point
    CHECK_EQ(parseString(R"("\udbff\udfff")").value_or("?"), std::string("\xF4\x8F\xBF\xBF"));
    // \u0000 is legal JSON and decodes to an embedded NUL
    const auto nul = parseString(R"("a\u0000b")");
    REQUIRE(nul.has_value());
    CHECK_EQ(nul->size(), 3u);
    CHECK_EQ(*nul, std::string("a\0b", 3));
    // A string that looks like JSON stays a string.
    CHECK_EQ(parseString(R"("{\"type\":\"param.set\"}")").value_or("?"), std::string("{\"type\":\"param.set\"}"));
}

TEST_CASE(accepts_raw_utf8) {
    const std::string raw = "\"\xE6\x97\xA5\xE6\x9C\xAC \xF0\x9F\x8E\xA7 \xC3\xA9 \x7F\"";
    CHECK_EQ(parseString(raw).value_or("?"), raw.substr(1, raw.size() - 2));
}

TEST_CASE(rejects_bad_strings) {
    const char* const bad[] = {
        R"("\ud83c")",        // lone high surrogate at the end
        R"("\ud83cx")",       // high surrogate followed by a normal char
        R"("\ud83c\u0041")",  // high surrogate followed by a non-surrogate escape
        R"("\ud83c\ud83c")",  // two high surrogates
        R"("\udfa7")",        // lone low surrogate
        R"("\x41")",          // invalid escape
        R"("\a")",
        R"("\U0041")",
        R"("\u12")",          // short \u
        R"("\u12G4")",
        R"("abc)",            // unterminated
        R"("abc\")",
        "\"a\nb\"",           // raw control characters
        "\"a\tb\"",
        "\"a\x1F" "b\"",
        "\"\xC3\"",           // truncated 2-byte sequence
        "\"\xC0\xAF\"",       // overlong '/'
        "\"\xE0\x80\xAF\"",   // overlong 3-byte
        "\"\xED\xA0\x80\"",   // UTF-8 encoded surrogate (CESU-8)
        "\"\xF4\x90\x80\x80\"", // above U+10FFFF
        "\"\x80\"",           // stray continuation byte
        "\"\xFF\"",
    };
    for (const char* text : bad) CHECK_MSG(rejects(text), std::string("accepted: ") + text);
    CHECK(rejects(std::string("\"a\0b\"", 5))); // raw NUL
}

// ---- numbers ---------------------------------------------------------------------------------

TEST_CASE(parses_numbers) {
    CHECK_EQ(parseNumber("0").value_or(-1), 0.0);
    CHECK_EQ(parseNumber("1").value_or(-1), 1.0);
    CHECK_EQ(parseNumber("-1").value_or(0), -1.0);
    CHECK_EQ(parseNumber("1.5").value_or(0), 1.5);
    CHECK_EQ(parseNumber("0.85").value_or(0), 0.85);
    CHECK_EQ(parseNumber("0.9090909090909091").value_or(0), 0.9090909090909091);
    CHECK_EQ(parseNumber("215.5").value_or(0), 215.5);
    CHECK_EQ(parseNumber("1e3").value_or(0), 1000.0);
    CHECK_EQ(parseNumber("1E3").value_or(0), 1000.0);
    CHECK_EQ(parseNumber("1e+3").value_or(0), 1000.0);
    CHECK_EQ(parseNumber("1e-3").value_or(0), 0.001);
    CHECK_EQ(parseNumber("-1.25e-2").value_or(0), -0.0125);
    CHECK_EQ(parseNumber("2.5E+02").value_or(0), 250.0);
    CHECK_EQ(parseNumber("0e999999999999").value_or(-1), 0.0);
    CHECK_EQ(parseNumber("4294967295").value_or(0), 4294967295.0);
    CHECK_EQ(parseNumber("9007199254740993").value_or(0), 9007199254740992.0); // rounds to nearest
    CHECK_EQ(parseNumber("123456789012345678901234567890").value_or(0), 1.2345678901234568e29);
    CHECK_EQ(parseNumber("1.7976931348623157e308").value_or(0), DBL_MAX);
    CHECK_EQ(parseNumber("-1.7976931348623157e308").value_or(0), -DBL_MAX);
    CHECK_EQ(parseNumber("2.2250738585072014e-308").value_or(0), DBL_MIN);
    CHECK_EQ(parseNumber("4.9406564584124654e-324").value_or(0), std::numeric_limits<double>::denorm_min());
    CHECK_EQ(parseNumber("5e-324").value_or(0), std::numeric_limits<double>::denorm_min());
    CHECK_EQ(parseNumber("0.000000000000000000000000000001").value_or(0), 1e-30);

    // -0 keeps its sign; underflow becomes a (signed) zero instead of an error.
    const auto negZero = parseNumber("-0");
    REQUIRE(negZero.has_value());
    CHECK(*negZero == 0.0 && std::signbit(*negZero));
    CHECK(sameBits(parseNumber("-0.0e5").value_or(1), -0.0));
    CHECK(sameBits(parseNumber("1e-400").value_or(1), 0.0));
    CHECK(sameBits(parseNumber("-1e-400").value_or(1), -0.0));
    CHECK(sameBits(parseNumber("1e-99999999999999999999").value_or(1), 0.0));
}

TEST_CASE(rejects_bad_numbers) {
    const char* const bad[] = {
        "01", "-01", "00", "+1", ".5", "-.5", "5.", "1.e3", "1e", "1e+", "1e-", "1E", "-", "--1",
        "0x10", "1_000", "1 000", "0,85", "1.5.2", "1e3e4", "NaN", "nan", "-NaN", "Infinity", "-Infinity",
        "inf", "-inf", "1e400", "-1e400", "1.7976931348623159e308", "1e99999999999999999999",
    };
    for (const char* text : bad) CHECK_MSG(rejects(text), std::string("accepted: ") + text);
    CHECK(rejects("{\"value\":0,85}"));
    CHECK(rejects("{\"value\":NaN}"));
    CHECK(rejects("[Infinity]"));

    CHECK(!parseJsonNumberToken("").has_value());
    CHECK(!parseJsonNumberToken("1 ").has_value());
    CHECK(!parseJsonNumberToken("0,5").has_value());
    CHECK_EQ(parseJsonNumberToken("0.5").value_or(0), 0.5);
}

TEST_CASE(formats_numbers_shortest_roundtrip) {
    CHECK_EQ(formatJsonNumber(0.85).value_or("?"), std::string("0.85"));
    CHECK_EQ(formatJsonNumber(1.0).value_or("?"), std::string("1"));
    CHECK_EQ(formatJsonNumber(0.0).value_or("?"), std::string("0"));
    CHECK_EQ(formatJsonNumber(-0.0).value_or("?"), std::string("-0"));
    CHECK_EQ(formatJsonNumber(-60.0).value_or("?"), std::string("-60"));
    CHECK_EQ(formatJsonNumber(215.5).value_or("?"), std::string("215.5"));
    CHECK_EQ(formatJsonNumber(4294967295.0).value_or("?"), std::string("4294967295"));
    CHECK_EQ(formatJsonNumber(0.9090909090909091).value_or("?"), std::string("0.9090909090909091"));
    CHECK_EQ(formatJsonNumber(0.1 + 0.2).value_or("?"), std::string("0.30000000000000004"));
    CHECK_EQ(formatJsonNumber(DBL_MAX).value_or("?"), std::string("1.7976931348623157e+308"));
    CHECK(!formatJsonNumber(std::numeric_limits<double>::quiet_NaN()).has_value());
    CHECK(!formatJsonNumber(std::numeric_limits<double>::infinity()).has_value());
    CHECK(!formatJsonNumber(-std::numeric_limits<double>::infinity()).has_value());

    const double samples[] = { 1e21, 1e-7, 123456789.123456789, 1.0 / 3.0, 2.0 / 3.0, 5e-324, DBL_MIN,
                               -DBL_MAX, 9007199254740993.0, 1e15, 1e16, 1e17, 0.1, 100.0 / 66.0 };
    for (double d : samples) {
        const auto text = formatJsonNumber(d);
        REQUIRE(text.has_value());
        const auto back = parseJsonNumberToken(*text);
        CHECK_MSG(back.has_value() && sameBits(*back, d), *text);
    }

    // Property: every finite double survives format -> parse bit-for-bit.
    std::mt19937_64 rng(0x4A4D52u);
    int checked = 0;
    for (int i = 0; i < 3000; ++i) {
        const uint64_t bits = rng();
        double d = 0;
        std::memcpy(&d, &bits, sizeof(d));
        if (!std::isfinite(d)) continue;
        const auto text = formatJsonNumber(d);
        const auto back = text ? parseJsonNumberToken(*text) : std::nullopt;
        if (!back || !sameBits(*back, d)) {
            CHECK_MSG(false, "round trip failed for " + text.value_or("<none>"));
            break;
        }
        ++checked;
    }
    CHECK(checked > 2500);
}

// ---- limits ----------------------------------------------------------------------------------

TEST_CASE(enforces_depth_limit) {
    CHECK_EQ(kJsonMaxDepth, 32);
    CHECK(accepts(nestedArrays(32)));
    CHECK(rejects(nestedArrays(33)));
    CHECK(accepts(nestedObjects(32)));
    CHECK(rejects(nestedObjects(33)));
    CHECK(rejects(nestedArrays(100000))); // no stack overflow: rejected at depth 33

    JsonParseLimits shallow;
    shallow.maxDepth = 2;
    CHECK(parseJson("[[1]]", shallow).has_value());
    CHECK(!parseJson("[[[1]]]", shallow).has_value());
    CHECK(parseJson("1", shallow).has_value()); // scalars have depth 0
}

TEST_CASE(enforces_size_limit) {
    CHECK_EQ(kJsonMaxBytes, static_cast<size_t>(512 * 1024));
    const std::string atLimit = "\"" + std::string(kJsonMaxBytes - 2, 'a') + "\"";
    CHECK_EQ(atLimit.size(), kJsonMaxBytes);
    CHECK(accepts(atLimit));
    const std::string overLimit = "\"" + std::string(kJsonMaxBytes - 1, 'a') + "\"";
    CHECK(rejects(overLimit));
    CHECK(rejects(std::string(kJsonMaxBytes, ' ') + "1")); // whitespace counts too

    JsonParseLimits tiny;
    tiny.maxBytes = 4;
    CHECK(parseJson("[12]", tiny).has_value());
    CHECK(!parseJson("[123]", tiny).has_value());
}

// ---- duplicate keys ---------------------------------------------------------------------------

TEST_CASE(rejects_duplicate_keys) {
    CHECK(rejects(R"({"a":1,"a":2})"));
    CHECK(rejects(R"({"a":1,"a":1})"));
    CHECK(rejects(R"({"a":1,"\u0061":2})")); // equal after unescaping
    CHECK(rejects(R"({"x":{"a":1,"b":2,"a":3}})"));
    CHECK(rejects(R"({"v":1,"type":"param.begin","type":"param.end","payload":{}})"));
    CHECK(accepts(R"({"a":1,"b":{"a":2},"c":[{"a":3},{"a":4}]})"));
    CHECK(accepts(R"({"a":1,"A":2,"a ":3})"));

    // Large objects use the sorted path.
    std::string big = "{";
    for (int i = 0; i < 40; ++i) big += (i ? ",\"k" : "\"k") + std::to_string(i) + "\":" + std::to_string(i);
    CHECK(accepts(big + "}"));
    CHECK(rejects(big + ",\"k17\":0}"));
}

// ---- writer ----------------------------------------------------------------------------------

TEST_CASE(serializes_compactly_in_insertion_order) {
    JsonValue obj = JsonValue::makeObject();
    obj.set("v", JsonValue::makeNumber(1));
    obj.set("type", JsonValue::makeString("x"));
    JsonValue arr = JsonValue::makeArray();
    arr.push(JsonValue::makeBool(true)).push(JsonValue::makeNull()).push(JsonValue::makeNumber(-0.5));
    obj.set("arr", std::move(arr));
    obj.set("empty", JsonValue::makeObject());
    obj.set("v", JsonValue::makeNumber(2)); // replaces, keeps position
    CHECK_EQ(toJsonText(obj).value_or("?"), std::string(R"({"v":2,"type":"x","arr":[true,null,-0.5],"empty":{}})"));
}

TEST_CASE(escapes_strings) {
    JsonValue s = JsonValue::makeString("q\" b\\ s/ \b\f\n\r\t \x01\x1F\x7F \xC3\xA9");
    CHECK_EQ(toJsonText(s).value_or("?"), std::string("\"q\\\" b\\\\ s/ \\b\\f\\n\\r\\t \\u0001\\u001f\x7F \xC3\xA9\""));
    CHECK_EQ(toJsonText(JsonValue::makeString(std::string("\0", 1))).value_or("?"), std::string("\"\\u0000\""));
    // Ill-formed UTF-8 is replaced so the output is always valid UTF-8.
    CHECK_EQ(toJsonText(JsonValue::makeString("a\xFF" "b\xC3")).value_or("?"),
             std::string("\"a\xEF\xBF\xBD" "b\xEF\xBF\xBD\""));
    CHECK_EQ(toJsonText(JsonValue::makeString("\xED\xA0\x80")).value_or("?"),
             std::string("\"\xEF\xBF\xBD\xEF\xBF\xBD\xEF\xBF\xBD\""));
    // Keys are escaped too.
    JsonValue obj = JsonValue::makeObject();
    obj.set("k\"\n", JsonValue::makeNull());
    CHECK_EQ(toJsonText(obj).value_or("?"), std::string("{\"k\\\"\\n\":null}"));

    // The public helper shares the same rules.
    CHECK_EQ(jmremote::escapeJsonString("a\"\\\x01\xFF"), std::string("a\\\"\\\\\\u0001\xEF\xBF\xBD"));
}

TEST_CASE(refuses_to_serialize_non_finite_numbers) {
    CHECK(!toJsonText(JsonValue::makeNumber(std::numeric_limits<double>::quiet_NaN())).has_value());
    JsonValue arr = JsonValue::makeArray();
    arr.push(JsonValue::makeNumber(1)).push(JsonValue::makeNumber(std::numeric_limits<double>::infinity()));
    CHECK(!toJsonText(arr).has_value());
    JsonValue obj = JsonValue::makeObject();
    obj.set("x", JsonValue::makeNumber(-std::numeric_limits<double>::infinity()));
    CHECK(!toJsonText(obj).has_value());
}

TEST_CASE(roundtrips_parse_serialize_parse) {
    const std::string text =
        R"({"s":"\"\\\/\b\f\n\r\t\u0001\u65e5\ud83c\udfa7","n":[0,-0,0.85,1e-7,-1.5e300,123456789],)"
        R"("b":[true,false,null],"o":{"nested":{"deeper":[[],[{}]]}}})";
    const auto first = parseJson(text);
    REQUIRE(first.has_value());
    const auto written = toJsonText(*first);
    REQUIRE(written.has_value());
    const auto second = parseJson(*written);
    REQUIRE(second.has_value());
    CHECK(jmremote::detail::jsonEquals(*first, *second));
    // Writer output is canonical: serializing again gives identical text.
    CHECK_EQ(toJsonText(*second).value_or("?"), *written);
}

TEST_CASE(json_equals_semantics) {
    using jmremote::detail::jsonEquals;
    CHECK(jsonEquals(*parseJson(R"({"a":1,"b":[1,2]})"), *parseJson(R"({"b":[1,2.0],"a":1e0})")));
    CHECK(!jsonEquals(*parseJson(R"({"a":1})"), *parseJson(R"({"a":1,"b":2})")));
    CHECK(!jsonEquals(*parseJson(R"([1,2])"), *parseJson(R"([2,1])")));
    CHECK(!jsonEquals(*parseJson(R"({"a":"1"})"), *parseJson(R"({"a":1})")));
    CHECK(!jsonEquals(*parseJson("null"), *parseJson("false")));
}

TEST_CASE(utf8_helpers) {
    using namespace jmremote::detail;
    const std::string jp = "\xE6\x97\xA5\xE6\x9C\xAC\xE8\xAA\x9E"; // 3 code points
    CHECK_EQ(utf8Length(jp), 3u);
    CHECK_EQ(utf8Length("\xF0\x9F\x8E\xA7"), 1u);
    CHECK_EQ(truncateUtf8(jp, 2), std::string("\xE6\x97\xA5\xE6\x9C\xAC"));
    CHECK_EQ(truncateUtf8(jp, 3), jp);
    CHECK_EQ(truncateUtf8(jp, 0), std::string());
    CHECK_EQ(truncateUtf8("abc", 10), std::string("abc"));
    CHECK_EQ(sanitizeUtf8("ok\xC3\xA9\x80"), std::string("ok\xC3\xA9\xEF\xBF\xBD"));
}

// ---- locale independence ----------------------------------------------------------------------

TEST_CASE(parser_and_writer_ignore_the_global_locale) {
    std::string localeName;
    const auto comma = testharness::findCommaDecimalLocale(&localeName);
    if (!comma) {
        testharness::note("SKIPPED: no locale with a ',' decimal separator is installed");
        return;
    }
    testharness::note("using global locale " + localeName);
    testharness::ScopedGlobalLocale scoped(*comma);

    // Sanity: the global locale really is in effect for naive formatting.
    std::ostringstream naive;
    naive << 0.85;
    CHECK_EQ(naive.str(), std::string("0,85"));
    char cbuf[32];
    std::snprintf(cbuf, sizeof(cbuf), "%.2f", 0.85);
    if (std::string(cbuf) != "0,85") testharness::note("C locale not switched by std::locale::global here");

    CHECK_EQ(parseNumber("0.85").value_or(0), 0.85);
    CHECK_EQ(parseNumber("-1.25e-2").value_or(0), -0.0125);
    CHECK(rejects("0,85"));
    CHECK_EQ(formatJsonNumber(0.85).value_or("?"), std::string("0.85"));
    CHECK_EQ(formatJsonNumber(1234567.5).value_or("?"), std::string("1234567.5")); // no grouping
    CHECK_EQ(formatJsonNumber(0.9090909090909091).value_or("?"), std::string("0.9090909090909091"));

    JsonValue obj = JsonValue::makeObject();
    obj.set("value", JsonValue::makeNumber(0.85));
    obj.set("big", JsonValue::makeNumber(18765));
    CHECK_EQ(toJsonText(obj).value_or("?"), std::string(R"({"value":0.85,"big":18765})"));
}

int main() { return testharness::runAll(); }
