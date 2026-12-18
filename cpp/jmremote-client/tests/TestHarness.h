#pragma once

// Minimal zero-dependency test harness for jmremote-client (no external test framework).
//
//   TEST_CASE(name) { CHECK(cond); CHECK_EQ(a, b); REQUIRE(cond); }
//   int main() { return testharness::runAll(); }
//
// CHECK records a failure and continues; REQUIRE records a failure and returns from the test.
// Unlike assert(), checks are active in every build configuration.

#include <cstdio>
#include <iomanip>
#include <iostream>
#include <locale>
#include <sstream>
#include <string>
#include <vector>

namespace testharness {

struct TestCase {
    const char* name;
    void (*fn)();
};

inline std::vector<TestCase>& registry() {
    static std::vector<TestCase> tests;
    return tests;
}

struct Counters {
    int checks = 0;
    int failures = 0;
};

inline Counters& counters() {
    static Counters c;
    return c;
}

struct Registrar {
    Registrar(const char* name, void (*fn)()) { registry().push_back({ name, fn }); }
};

inline void reportFailure(const char* file, int line, const std::string& message) {
    ++counters().failures;
    std::cerr << file << "(" << line << "): FAILED: " << message << "\n";
}

/// Printable form of a value for failure messages (strings are quoted, bytes >= 0x7F hex-escaped).
template <typename T>
std::string describe(const T& value) {
    std::ostringstream os;
    os.imbue(std::locale::classic());
    os << std::setprecision(17) << value;
    return os.str();
}

inline std::string describe(const std::string& value) {
    std::string out = "\"";
    for (unsigned char c : value) {
        if (c >= 0x20 && c < 0x7F) {
            out.push_back(static_cast<char>(c));
        } else {
            char buf[8];
            std::snprintf(buf, sizeof(buf), "\\x%02X", c);
            out += buf;
        }
    }
    return out + "\"";
}

inline std::string describe(const char* value) { return describe(std::string(value)); }
inline std::string describe(bool value) { return value ? "true" : "false"; }

inline void note(const std::string& message) { std::cout << "    note: " << message << "\n"; }

inline int runAll() {
    int failedTests = 0;
    for (const auto& t : registry()) {
        const int before = counters().failures;
        std::cout << "[ RUN      ] " << t.name << "\n";
        t.fn();
        const bool ok = counters().failures == before;
        if (!ok) ++failedTests;
        std::cout << (ok ? "[       OK ] " : "[  FAILED  ] ") << t.name << "\n";
    }
    std::cout << "\n" << registry().size() << " test cases, " << counters().checks << " checks, "
              << failedTests << " failed test cases, " << counters().failures << " failed checks\n";
    return counters().failures == 0 ? 0 : 1;
}

} // namespace testharness

#define TEST_CASE(name)                                                                    \
    static void name();                                                                    \
    static const ::testharness::Registrar name##_registrar(#name, &name);                  \
    static void name()

#define CHECK(cond)                                                                        \
    do {                                                                                   \
        ++::testharness::counters().checks;                                                \
        if (!(cond)) ::testharness::reportFailure(__FILE__, __LINE__, "CHECK(" #cond ")"); \
    } while (0)

#define CHECK_MSG(cond, msg)                                                               \
    do {                                                                                   \
        ++::testharness::counters().checks;                                                \
        if (!(cond)) {                                                                     \
            ::testharness::reportFailure(__FILE__, __LINE__,                               \
                                         std::string("CHECK(" #cond "): ") + (msg));       \
        }                                                                                  \
    } while (0)

#define CHECK_EQ(actual, expected)                                                         \
    do {                                                                                   \
        ++::testharness::counters().checks;                                                \
        const auto& jmrt_a = (actual);                                                     \
        const auto& jmrt_e = (expected);                                                   \
        if (!(jmrt_a == jmrt_e)) {                                                         \
            ::testharness::reportFailure(__FILE__, __LINE__,                               \
                                         "CHECK_EQ(" #actual ", " #expected "): got " +    \
                                             ::testharness::describe(jmrt_a) +             \
                                             ", expected " + ::testharness::describe(jmrt_e)); \
        }                                                                                  \
    } while (0)

#define REQUIRE(cond)                                                                      \
    do {                                                                                   \
        ++::testharness::counters().checks;                                                \
        if (!(cond)) {                                                                     \
            ::testharness::reportFailure(__FILE__, __LINE__, "REQUIRE(" #cond ")");        \
            return;                                                                        \
        }                                                                                  \
    } while (0)

#define REQUIRE_MSG(cond, msg)                                                             \
    do {                                                                                   \
        ++::testharness::counters().checks;                                                \
        if (!(cond)) {                                                                     \
            ::testharness::reportFailure(__FILE__, __LINE__,                               \
                                         std::string("REQUIRE(" #cond "): ") + (msg));     \
            return;                                                                        \
        }                                                                                  \
    } while (0)
