#pragma once

// Test stub: the few iPlug2 types and members IPlug2RemoteBridge / IPlug2RemoteSession use, with
// the same names and signatures as iPlug2 (IPlug/IPlugAPIBase.h, IPlugParameter.h,
// IPlugEditorDelegate.h, WDL/wdlstring.h). The fake plugin records every call it receives.

#include <cmath>
#include <cstdio>
#include <memory>
#include <string>
#include <vector>

class WDL_String {
public:
    const char* Get() const { return s_.c_str(); }
    void Set(const char* s) { s_ = s != nullptr ? s : ""; }

private:
    std::string s_;
};

namespace iplug {

class IParam {
public:
    enum EParamType { kTypeNone, kTypeBool, kTypeInt, kTypeEnum, kTypeDouble };

    void InitDouble(const char* name, double defaultVal, double minVal, double maxVal, const char* label) {
        type_ = kTypeDouble;
        name_ = name;
        min_ = minVal;
        max_ = maxVal;
        default_ = defaultVal;
        value_ = defaultVal;
        label_ = label;
    }
    void InitEnum(const char* name, int defaultVal, std::vector<std::string> texts) {
        type_ = kTypeEnum;
        name_ = name;
        min_ = 0.0;
        max_ = static_cast<double>(texts.size()) - 1.0;
        default_ = defaultVal;
        value_ = defaultVal;
        texts_ = std::move(texts);
    }

    double GetNormalized() const { return ToNormalized(value_); }
    double Value() const { return value_; }
    void SetNormalized(double norm) { value_ = FromNormalized(norm); }
    double ToNormalized(double v) const { return max_ > min_ ? (v - min_) / (max_ - min_) : 0.0; }
    double FromNormalized(double n) const {
        const double v = min_ + n * (max_ - min_);
        return type_ == kTypeEnum ? std::round(v) : v;
    }
    void GetDisplay(WDL_String& display, bool withDisplayText = true) const {
        if (withDisplayText && type_ == kTypeEnum) {
            display.Set(GetDisplayText(value_));
            return;
        }
        char buf[32];
        std::snprintf(buf, sizeof(buf), "%.1f", value_);
        display.Set(buf);
    }
    const char* GetName() const { return name_.c_str(); }
    const char* GetLabel() const { return label_.c_str(); }
    const char* GetDisplayText(double value) const {
        const int i = static_cast<int>(std::lround(value - min_));
        return i >= 0 && i < static_cast<int>(texts_.size()) ? texts_[static_cast<size_t>(i)].c_str() : "";
    }
    EParamType Type() const { return type_; }
    double GetDefault(bool normalized = false) const { return normalized ? ToNormalized(default_) : default_; }
    double GetMin() const { return min_; }
    double GetMax() const { return max_; }

    double value_ = 0.0; // tests set it directly to play the host / editor

private:
    EParamType type_ = kTypeNone;
    std::string name_;
    std::string label_;
    std::vector<std::string> texts_;
    double min_ = 0.0;
    double max_ = 1.0;
    double default_ = 0.0;
};

class IPlugAPIBase {
public:
    struct Call {
        std::string what; // "begin" | "setUI" | "setDelegate" | "end"
        int paramIdx;
        double value;
    };

    explicit IPlugAPIBase(int nParams) : params_(static_cast<size_t>(nParams)) {}
    virtual ~IPlugAPIBase() = default;

    IParam* GetParam(int idx) { return &params_[static_cast<size_t>(idx)]; }
    const IParam* GetParam(int idx) const { return &params_[static_cast<size_t>(idx)]; }
    int NParams() const { return static_cast<int>(params_.size()); }
    const char* GetAPIStr() const { return "APP"; }

    virtual void BeginInformHostOfParamChangeFromUI(int paramIdx) { calls.push_back({ "begin", paramIdx, 0.0 }); }
    virtual void EndInformHostOfParamChangeFromUI(int paramIdx) { calls.push_back({ "end", paramIdx, 0.0 }); }
    virtual void SendParameterValueFromUI(int paramIdx, double normalizedValue) {
        GetParam(paramIdx)->SetNormalized(normalizedValue);
        calls.push_back({ "setUI", paramIdx, normalizedValue });
    }
    virtual void SendParameterValueFromDelegate(int paramIdx, double value, bool normalized) {
        calls.push_back({ normalized ? "setDelegate" : "setDelegateReal", paramIdx, value });
    }

    std::vector<Call> calls;

private:
    std::vector<IParam> params_;
};

} // namespace iplug
