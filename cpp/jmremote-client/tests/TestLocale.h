#pragma once

// Helpers to run code under a global locale whose decimal separator is ',' (e.g. de_DE), to
// prove that JSON parsing / writing does not depend on the host's locale. Hosts (DAWs) are
// free to call std::locale::global / setlocale, so the plugin cannot assume "C".

#include <exception>
#include <locale>
#include <optional>
#include <string>

namespace testharness {

inline std::optional<std::locale> findCommaDecimalLocale(std::string* nameOut = nullptr) {
    static const char* const kCandidates[] = {
        "de_DE.UTF-8", "de_DE.utf8", "de_DE", "de-DE", "German_Germany.1252",
        "fr_FR.UTF-8", "fr_FR.utf8", "fr_FR", "fr-FR", "French_France.1252",
        "nl_NL.UTF-8", "es_ES.UTF-8", "it_IT.UTF-8", "ru_RU.UTF-8", "pt_BR.UTF-8",
    };
    for (const char* name : kCandidates) {
        try {
            std::locale loc(name);
            if (std::use_facet<std::numpunct<char>>(loc).decimal_point() == ',') {
                if (nameOut != nullptr) *nameOut = name;
                return loc;
            }
        } catch (const std::exception&) {
            // not installed on this machine
        }
    }
    return std::nullopt;
}

/// Sets the global C++ locale (and, for named locales, the C locale) for the current scope.
class ScopedGlobalLocale {
public:
    explicit ScopedGlobalLocale(const std::locale& loc) : previous_(std::locale::global(loc)) {}
    ~ScopedGlobalLocale() { std::locale::global(previous_); }
    ScopedGlobalLocale(const ScopedGlobalLocale&) = delete;
    ScopedGlobalLocale& operator=(const ScopedGlobalLocale&) = delete;

private:
    std::locale previous_;
};

} // namespace testharness
