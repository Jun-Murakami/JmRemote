#include "Json.h"

#include "jmremote/Types.h"

#include <algorithm>
#include <cfloat>
#include <cmath>
#include <iomanip>
#include <ios>
#include <locale>
#include <sstream>

namespace jmremote {
namespace detail {

namespace {

constexpr char kReplacementChar[] = "\xEF\xBF\xBD"; // U+FFFD

bool isDigit(char c) { return c >= '0' && c <= '9'; }

int hexValue(char c) {
    if (c >= '0' && c <= '9') return c - '0';
    if (c >= 'a' && c <= 'f') return c - 'a' + 10;
    if (c >= 'A' && c <= 'F') return c - 'A' + 10;
    return -1;
}

/// Length of the well-formed UTF-8 sequence at s[0..avail), or 0 if it is ill-formed
/// (Unicode Table 3-7: no overlongs, no surrogates, nothing above U+10FFFF).
std::size_t utf8SequenceLength(const unsigned char* s, std::size_t avail) {
    if (avail == 0) return 0;
    const unsigned char b0 = s[0];
    if (b0 < 0x80) return 1;
    auto cont = [&](std::size_t i, unsigned char lo, unsigned char hi) {
        return i < avail && s[i] >= lo && s[i] <= hi;
    };
    if (b0 >= 0xC2 && b0 <= 0xDF) return cont(1, 0x80, 0xBF) ? 2 : 0;
    if (b0 == 0xE0) return cont(1, 0xA0, 0xBF) && cont(2, 0x80, 0xBF) ? 3 : 0;
    if ((b0 >= 0xE1 && b0 <= 0xEC) || b0 == 0xEE || b0 == 0xEF) {
        return cont(1, 0x80, 0xBF) && cont(2, 0x80, 0xBF) ? 3 : 0;
    }
    if (b0 == 0xED) return cont(1, 0x80, 0x9F) && cont(2, 0x80, 0xBF) ? 3 : 0;
    if (b0 == 0xF0) return cont(1, 0x90, 0xBF) && cont(2, 0x80, 0xBF) && cont(3, 0x80, 0xBF) ? 4 : 0;
    if (b0 >= 0xF1 && b0 <= 0xF3) {
        return cont(1, 0x80, 0xBF) && cont(2, 0x80, 0xBF) && cont(3, 0x80, 0xBF) ? 4 : 0;
    }
    if (b0 == 0xF4) return cont(1, 0x80, 0x8F) && cont(2, 0x80, 0xBF) && cont(3, 0x80, 0xBF) ? 4 : 0;
    return 0;
}

void appendUtf8(std::string& out, uint32_t cp) {
    if (cp < 0x80) {
        out.push_back(static_cast<char>(cp));
    } else if (cp < 0x800) {
        out.push_back(static_cast<char>(0xC0u | (cp >> 6)));
        out.push_back(static_cast<char>(0x80u | (cp & 0x3Fu)));
    } else if (cp < 0x10000) {
        out.push_back(static_cast<char>(0xE0u | (cp >> 12)));
        out.push_back(static_cast<char>(0x80u | ((cp >> 6) & 0x3Fu)));
        out.push_back(static_cast<char>(0x80u | (cp & 0x3Fu)));
    } else {
        out.push_back(static_cast<char>(0xF0u | (cp >> 18)));
        out.push_back(static_cast<char>(0x80u | ((cp >> 12) & 0x3Fu)));
        out.push_back(static_cast<char>(0x80u | ((cp >> 6) & 0x3Fu)));
        out.push_back(static_cast<char>(0x80u | (cp & 0x3Fu)));
    }
}

/// Scans a JSON number (RFC 8259 grammar) starting at pos. On success pos is one past it.
bool scanJsonNumber(std::string_view s, std::size_t& pos) {
    const std::size_t n = s.size();
    std::size_t i = pos;
    if (i < n && s[i] == '-') ++i;
    if (i >= n) return false;
    if (s[i] == '0') {
        ++i;
    } else if (s[i] >= '1' && s[i] <= '9') {
        while (i < n && isDigit(s[i])) ++i;
    } else {
        return false;
    }
    if (i < n && s[i] == '.') {
        ++i;
        if (i >= n || !isDigit(s[i])) return false;
        while (i < n && isDigit(s[i])) ++i;
    }
    if (i < n && (s[i] == 'e' || s[i] == 'E')) {
        ++i;
        if (i < n && (s[i] == '+' || s[i] == '-')) ++i;
        if (i >= n || !isDigit(s[i])) return false;
        while (i < n && isDigit(s[i])) ++i;
    }
    pos = i;
    return true;
}

/// Locale-independent number conversion. Streams are imbued with the classic locale once and
/// reused for the lifetime of one parse / serialize call.
class NumberCodec {
public:
    NumberCodec() {
        in_.imbue(std::locale::classic());
        out_.imbue(std::locale::classic());
    }

    /// token must already match the JSON number grammar.
    std::optional<double> parse(std::string_view token) {
        const bool negative = !token.empty() && token[0] == '-';
        const double signedZero = negative ? -0.0 : 0.0;
        std::size_t i = negative ? 1u : 0u;
        const std::size_t n = token.size();

        // Decimal exponent of the leading significant digit, to classify overflow / underflow
        // before handing the token to the standard library (whose ERANGE reporting differs).
        bool anyNonZero = false;
        long long leadExp = 0;
        const std::size_t intStart = i;
        while (i < n && isDigit(token[i])) ++i;
        const std::size_t intLen = i - intStart;
        for (std::size_t k = intStart; k < intStart + intLen; ++k) {
            if (token[k] != '0') {
                anyNonZero = true;
                leadExp = static_cast<long long>(intLen - (k - intStart)) - 1;
                break;
            }
        }
        if (i < n && token[i] == '.') {
            ++i;
            const std::size_t fracStart = i;
            while (i < n && isDigit(token[i])) ++i;
            if (!anyNonZero) {
                for (std::size_t k = fracStart; k < i; ++k) {
                    if (token[k] != '0') {
                        anyNonZero = true;
                        leadExp = -static_cast<long long>(k - fracStart + 1);
                        break;
                    }
                }
            }
        }
        long long exp10 = 0;
        if (i < n && (token[i] == 'e' || token[i] == 'E')) {
            ++i;
            bool expNegative = false;
            if (i < n && (token[i] == '+' || token[i] == '-')) {
                expNegative = token[i] == '-';
                ++i;
            }
            while (i < n && isDigit(token[i])) {
                exp10 = std::min<long long>(exp10 * 10 + (token[i] - '0'), 1000000);
                ++i;
            }
            if (expNegative) exp10 = -exp10;
        }

        if (!anyNonZero) return signedZero;
        const long long sciExp = leadExp + exp10;
        if (sciExp > 400) return std::nullopt;   // far beyond DBL_MAX (~1.8e308)
        if (sciExp < -400) return signedZero;     // far below the smallest subnormal (~4.9e-324)

        in_.clear();
        in_.str(std::string(token));
        double d = 0.0;
        in_ >> d;
        if (in_.fail()) {
            // Libraries report subnormal / underflowing results differently; accept them.
            if (std::isfinite(d) && std::fabs(d) < DBL_MIN) return d == 0.0 ? signedZero : d;
            return std::nullopt; // overflow
        }
        if (!std::isfinite(d)) return std::nullopt;
        return d;
    }

    std::optional<std::string> format(double d) {
        if (!std::isfinite(d)) return std::nullopt;
        std::string text;
        for (int precision = 15; precision <= 17; ++precision) {
            out_.str(std::string());
            out_.clear();
            out_ << std::setprecision(precision) << d;
            text = out_.str();
            if (precision == 17) break; // max_digits10: always round-trips
            std::size_t pos = 0;
            if (!scanJsonNumber(text, pos) || pos != text.size()) continue;
            const auto back = parse(text);
            if (back && *back == d && std::signbit(*back) == std::signbit(d)) break;
        }
        std::size_t pos = 0;
        if (!scanJsonNumber(text, pos) || pos != text.size()) return std::nullopt;
        return text;
    }

private:
    std::istringstream in_;
    std::ostringstream out_;
};

class Parser {
public:
    Parser(std::string_view text, const JsonParseLimits& limits) : s_(text), limits_(limits) {}

    bool parseDocument(JsonValue& out) {
        if (s_.size() > limits_.maxBytes) return fail("document exceeds size limit");
        skipWhitespace();
        if (!parseValue(out, 0)) return false;
        skipWhitespace();
        if (pos_ != s_.size()) return fail("trailing characters after JSON value");
        return true;
    }

    std::string error;

private:
    bool fail(const char* what) {
        if (error.empty()) error = std::string(what) + " (offset " + std::to_string(pos_) + ")";
        return false;
    }

    bool atEnd() const { return pos_ >= s_.size(); }
    char peek() const { return s_[pos_]; }

    void skipWhitespace() {
        while (!atEnd()) {
            const char c = peek();
            if (c != ' ' && c != '\t' && c != '\n' && c != '\r') break;
            ++pos_;
        }
    }

    bool parseValue(JsonValue& out, int depth) {
        if (atEnd()) return fail("unexpected end of input");
        const char c = peek();
        switch (c) {
            case '{': return parseObject(out, depth + 1);
            case '[': return parseArray(out, depth + 1);
            case '"': {
                std::string str;
                if (!parseString(str)) return false;
                out = JsonValue::makeString(std::move(str));
                return true;
            }
            case 't': return parseLiteral("true", JsonValue::makeBool(true), out);
            case 'f': return parseLiteral("false", JsonValue::makeBool(false), out);
            case 'n': return parseLiteral("null", JsonValue::makeNull(), out);
            default:
                if (c == '-' || isDigit(c)) return parseNumber(out);
                return fail("unexpected character");
        }
    }

    bool parseLiteral(std::string_view literal, JsonValue value, JsonValue& out) {
        if (s_.substr(pos_, literal.size()) != literal) return fail("invalid literal");
        pos_ += literal.size();
        out = std::move(value);
        return true;
    }

    bool parseNumber(JsonValue& out) {
        const std::size_t start = pos_;
        std::size_t end = pos_;
        if (!scanJsonNumber(s_, end)) return fail("invalid number");
        pos_ = end;
        const auto value = numbers_.parse(s_.substr(start, end - start));
        if (!value) {
            pos_ = start;
            return fail("number out of range");
        }
        out = JsonValue::makeNumber(*value);
        return true;
    }

    bool readHex4(uint32_t& out) {
        if (s_.size() - pos_ < 4) return fail("truncated \\u escape");
        uint32_t v = 0;
        for (int k = 0; k < 4; ++k) {
            const int h = hexValue(s_[pos_ + static_cast<std::size_t>(k)]);
            if (h < 0) return fail("invalid \\u escape");
            v = (v << 4) | static_cast<uint32_t>(h);
        }
        pos_ += 4;
        out = v;
        return true;
    }

    bool parseString(std::string& out) {
        ++pos_; // opening quote
        while (true) {
            if (atEnd()) return fail("unterminated string");
            const auto c = static_cast<unsigned char>(peek());
            if (c == '"') {
                ++pos_;
                return true;
            }
            if (c == '\\') {
                ++pos_;
                if (atEnd()) return fail("unterminated escape");
                const char e = peek();
                ++pos_;
                switch (e) {
                    case '"': out.push_back('"'); break;
                    case '\\': out.push_back('\\'); break;
                    case '/': out.push_back('/'); break;
                    case 'b': out.push_back('\b'); break;
                    case 'f': out.push_back('\f'); break;
                    case 'n': out.push_back('\n'); break;
                    case 'r': out.push_back('\r'); break;
                    case 't': out.push_back('\t'); break;
                    case 'u': {
                        uint32_t cu = 0;
                        if (!readHex4(cu)) return false;
                        if (cu >= 0xDC00 && cu <= 0xDFFF) return fail("lone low surrogate");
                        if (cu >= 0xD800 && cu <= 0xDBFF) {
                            if (s_.size() - pos_ < 2 || s_[pos_] != '\\' || s_[pos_ + 1] != 'u') {
                                return fail("lone high surrogate");
                            }
                            pos_ += 2;
                            uint32_t lo = 0;
                            if (!readHex4(lo)) return false;
                            if (lo < 0xDC00 || lo > 0xDFFF) return fail("lone high surrogate");
                            cu = 0x10000u + ((cu - 0xD800u) << 10) + (lo - 0xDC00u);
                        }
                        appendUtf8(out, cu);
                        break;
                    }
                    default: return fail("invalid escape");
                }
                continue;
            }
            if (c < 0x20) return fail("unescaped control character in string");
            if (c < 0x80) {
                out.push_back(static_cast<char>(c));
                ++pos_;
                continue;
            }
            const std::size_t len = utf8SequenceLength(
                reinterpret_cast<const unsigned char*>(s_.data() + pos_), s_.size() - pos_);
            if (len == 0) return fail("invalid UTF-8 in string");
            out.append(s_.data() + pos_, len);
            pos_ += len;
        }
    }

    bool parseArray(JsonValue& out, int depth) {
        if (depth > limits_.maxDepth) return fail("nesting too deep");
        ++pos_; // '['
        JsonValue arr = JsonValue::makeArray();
        skipWhitespace();
        if (!atEnd() && peek() == ']') {
            ++pos_;
            out = std::move(arr);
            return true;
        }
        while (true) {
            skipWhitespace();
            JsonValue item;
            if (!parseValue(item, depth)) return false;
            arr.mutableItems().push_back(std::move(item));
            skipWhitespace();
            if (atEnd()) return fail("unterminated array");
            const char c = peek();
            ++pos_;
            if (c == ']') break;
            if (c != ',') {
                --pos_;
                return fail("expected ',' or ']'");
            }
        }
        out = std::move(arr);
        return true;
    }

    bool parseObject(JsonValue& out, int depth) {
        if (depth > limits_.maxDepth) return fail("nesting too deep");
        ++pos_; // '{'
        JsonValue obj = JsonValue::makeObject();
        skipWhitespace();
        if (!atEnd() && peek() == '}') {
            ++pos_;
            out = std::move(obj);
            return true;
        }
        while (true) {
            skipWhitespace();
            if (atEnd() || peek() != '"') return fail("expected object key");
            std::string key;
            if (!parseString(key)) return false;
            skipWhitespace();
            if (atEnd() || peek() != ':') return fail("expected ':'");
            ++pos_;
            skipWhitespace();
            JsonValue value;
            if (!parseValue(value, depth)) return false;
            obj.mutableMembers().emplace_back(std::move(key), std::move(value));
            skipWhitespace();
            if (atEnd()) return fail("unterminated object");
            const char c = peek();
            ++pos_;
            if (c == '}') break;
            if (c != ',') {
                --pos_;
                return fail("expected ',' or '}'");
            }
        }
        if (hasDuplicateKeys(obj.members())) return fail("duplicate object key");
        out = std::move(obj);
        return true;
    }

    static bool hasDuplicateKeys(const JsonValue::Object& members) {
        const std::size_t n = members.size();
        if (n < 2) return false;
        if (n <= 16) {
            for (std::size_t a = 0; a + 1 < n; ++a) {
                for (std::size_t b = a + 1; b < n; ++b) {
                    if (members[a].first == members[b].first) return true;
                }
            }
            return false;
        }
        std::vector<std::string_view> keys;
        keys.reserve(n);
        for (const auto& m : members) keys.emplace_back(m.first);
        std::sort(keys.begin(), keys.end());
        return std::adjacent_find(keys.begin(), keys.end()) != keys.end();
    }

    std::string_view s_;
    std::size_t pos_ = 0;
    JsonParseLimits limits_;
    NumberCodec numbers_;
};

bool writeValue(const JsonValue& v, std::string& out, NumberCodec& numbers) {
    switch (v.type()) {
        case JsonValue::Type::Null: out += "null"; return true;
        case JsonValue::Type::Bool: out += v.asBool() ? "true" : "false"; return true;
        case JsonValue::Type::Number: {
            const auto text = numbers.format(v.asNumber());
            if (!text) return false;
            out += *text;
            return true;
        }
        case JsonValue::Type::String:
            out.push_back('"');
            appendJsonEscaped(out, v.asString());
            out.push_back('"');
            return true;
        case JsonValue::Type::Array: {
            out.push_back('[');
            bool first = true;
            for (const auto& item : v.items()) {
                if (!first) out.push_back(',');
                first = false;
                if (!writeValue(item, out, numbers)) return false;
            }
            out.push_back(']');
            return true;
        }
        case JsonValue::Type::Object: {
            out.push_back('{');
            bool first = true;
            for (const auto& member : v.members()) {
                if (!first) out.push_back(',');
                first = false;
                out.push_back('"');
                appendJsonEscaped(out, member.first);
                out += "\":";
                if (!writeValue(member.second, out, numbers)) return false;
            }
            out.push_back('}');
            return true;
        }
    }
    return false;
}

} // namespace

const JsonValue* JsonValue::find(std::string_view key) const {
    if (type_ != Type::Object) return nullptr;
    for (const auto& m : object_) {
        if (m.first == key) return &m.second;
    }
    return nullptr;
}

JsonValue& JsonValue::push(JsonValue v) {
    array_.push_back(std::move(v));
    return *this;
}

JsonValue& JsonValue::set(std::string key, JsonValue v) {
    for (auto& m : object_) {
        if (m.first == key) {
            m.second = std::move(v);
            return *this;
        }
    }
    object_.emplace_back(std::move(key), std::move(v));
    return *this;
}

std::optional<JsonValue> parseJson(std::string_view text, const JsonParseLimits& limits, std::string* errorOut) {
    Parser parser(text, limits);
    JsonValue value;
    if (!parser.parseDocument(value)) {
        if (errorOut != nullptr) *errorOut = parser.error;
        return std::nullopt;
    }
    return value;
}

bool serializeJson(const JsonValue& value, std::string& out) {
    NumberCodec numbers;
    out.clear();
    return writeValue(value, out, numbers);
}

std::optional<std::string> toJsonText(const JsonValue& value) {
    std::string out;
    if (!serializeJson(value, out)) return std::nullopt;
    return out;
}

void appendJsonEscaped(std::string& out, std::string_view s) {
    static constexpr char kHex[] = "0123456789abcdef";
    const auto* bytes = reinterpret_cast<const unsigned char*>(s.data());
    const std::size_t n = s.size();
    std::size_t i = 0;
    while (i < n) {
        const unsigned char c = bytes[i];
        if (c < 0x80) {
            switch (c) {
                case '"': out += "\\\""; break;
                case '\\': out += "\\\\"; break;
                case '\b': out += "\\b"; break;
                case '\f': out += "\\f"; break;
                case '\n': out += "\\n"; break;
                case '\r': out += "\\r"; break;
                case '\t': out += "\\t"; break;
                default:
                    if (c < 0x20) {
                        out += "\\u00";
                        out.push_back(kHex[c >> 4]);
                        out.push_back(kHex[c & 0x0F]);
                    } else {
                        out.push_back(static_cast<char>(c));
                    }
            }
            ++i;
            continue;
        }
        const std::size_t len = utf8SequenceLength(bytes + i, n - i);
        if (len == 0) {
            out += kReplacementChar;
            ++i;
        } else {
            out.append(s.data() + i, len);
            i += len;
        }
    }
}

std::string sanitizeUtf8(std::string_view s) {
    std::string out;
    out.reserve(s.size());
    const auto* bytes = reinterpret_cast<const unsigned char*>(s.data());
    std::size_t i = 0;
    while (i < s.size()) {
        const std::size_t len = utf8SequenceLength(bytes + i, s.size() - i);
        if (len == 0) {
            out += kReplacementChar;
            ++i;
        } else {
            out.append(s.data() + i, len);
            i += len;
        }
    }
    return out;
}

std::size_t utf8Length(std::string_view s) {
    const auto* bytes = reinterpret_cast<const unsigned char*>(s.data());
    std::size_t count = 0;
    std::size_t i = 0;
    while (i < s.size()) {
        const std::size_t len = utf8SequenceLength(bytes + i, s.size() - i);
        i += len == 0 ? 1 : len;
        ++count;
    }
    return count;
}

std::string truncateUtf8(std::string_view s, std::size_t maxCodePoints) {
    const auto* bytes = reinterpret_cast<const unsigned char*>(s.data());
    std::size_t count = 0;
    std::size_t i = 0;
    while (i < s.size() && count < maxCodePoints) {
        const std::size_t len = utf8SequenceLength(bytes + i, s.size() - i);
        i += len == 0 ? 1 : len;
        ++count;
    }
    return std::string(s.substr(0, i));
}

std::optional<double> parseJsonNumberToken(std::string_view token) {
    std::size_t pos = 0;
    if (!scanJsonNumber(token, pos) || pos != token.size()) return std::nullopt;
    NumberCodec numbers;
    return numbers.parse(token);
}

std::optional<std::string> formatJsonNumber(double d) {
    NumberCodec numbers;
    return numbers.format(d);
}

bool jsonEquals(const JsonValue& a, const JsonValue& b) {
    if (a.type() != b.type()) return false;
    switch (a.type()) {
        case JsonValue::Type::Null: return true;
        case JsonValue::Type::Bool: return a.asBool() == b.asBool();
        case JsonValue::Type::Number: return a.asNumber() == b.asNumber();
        case JsonValue::Type::String: return a.asString() == b.asString();
        case JsonValue::Type::Array: {
            const auto& x = a.items();
            const auto& y = b.items();
            if (x.size() != y.size()) return false;
            for (std::size_t i = 0; i < x.size(); ++i) {
                if (!jsonEquals(x[i], y[i])) return false;
            }
            return true;
        }
        case JsonValue::Type::Object: {
            if (a.members().size() != b.members().size()) return false;
            for (const auto& m : a.members()) {
                const JsonValue* other = b.find(m.first);
                if (other == nullptr || !jsonEquals(m.second, *other)) return false;
            }
            return true;
        }
    }
    return false;
}

} // namespace detail
} // namespace jmremote

namespace jmremote {

// Public helper declared in jmremote/Types.h; shares the writer's escaping rules (control
// characters as \u00XX, ill-formed UTF-8 replaced with U+FFFD).
std::string escapeJsonString(const std::string& s) {
    std::string out;
    out.reserve(s.size() + 8);
    detail::appendJsonEscaped(out, s);
    return out;
}

} // namespace jmremote
