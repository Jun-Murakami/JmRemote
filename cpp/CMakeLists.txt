# Entry point for plugins that take JmRemote with FetchContent (docs/04 §1, ADR-08):
#
#   FetchContent_Declare(jmremote GIT_REPOSITORY <url> GIT_TAG <tag> SOURCE_SUBDIR cpp)
#   FetchContent_MakeAvailable(jmremote)
#   target_link_libraries(MyPlugin PRIVATE jmremote::juce_adapter)   # JUCE; or jmremote::client
#   target_link_libraries(MyPlugin-<fmt> PRIVATE jmremote::iplug2_adapter)  # iPlug2
#
# For local development, point FetchContent at a checkout instead of the tag:
#   -DFETCHCONTENT_SOURCE_DIR_JMREMOTE=<path to JmRemote>
cmake_minimum_required(VERSION 3.20)
project(jmremote_cpp VERSION 1.0.0 LANGUAGES CXX)

add_subdirectory(jmremote-client)

# JUCE adapter (header-only). The consuming plugin provides the JUCE modules; this target only
# adds the include path and the client library.
add_library(jmremote_juce_adapter INTERFACE)
add_library(jmremote::juce_adapter ALIAS jmremote_juce_adapter)
target_include_directories(jmremote_juce_adapter INTERFACE
    $<BUILD_INTERFACE:${CMAKE_CURRENT_SOURCE_DIR}/adapters/juce>)
target_link_libraries(jmremote_juce_adapter INTERFACE jmremote::client)
# Compiled into each consumer once: reads clap-juce-extensions' host pointer (JuceHostEditorRequest.h).
target_sources(jmremote_juce_adapter INTERFACE
    ${CMAKE_CURRENT_SOURCE_DIR}/adapters/juce/JuceHostEditorRequest.cpp)

# iPlug2 adapter (header-only). The consuming plugin target provides iPlug2 (its include paths and
# the editor-delegate defines); this target only adds the include path and the client library.
add_library(jmremote_iplug2_adapter INTERFACE)
add_library(jmremote::iplug2_adapter ALIAS jmremote_iplug2_adapter)
target_include_directories(jmremote_iplug2_adapter INTERFACE
    $<BUILD_INTERFACE:${CMAKE_CURRENT_SOURCE_DIR}/adapters/iplug2>)
target_link_libraries(jmremote_iplug2_adapter INTERFACE jmremote::client)

# Adapter tests (no iPlug2 checkout needed: they compile the adapter against a stub of the few
# iPlug2 APIs it uses). Build from this directory:
#   cmake -S cpp -B build-cpp -DJMREMOTE_BUILD_TESTS=ON && cmake --build build-cpp && ctest --test-dir build-cpp
if(JMREMOTE_BUILD_TESTS)
    enable_testing()
    add_executable(jmremote_iplug2_adapter_tests adapters/iplug2/tests/test_iplug2_bridge.cpp)
    target_include_directories(jmremote_iplug2_adapter_tests PRIVATE
        ${CMAKE_CURRENT_SOURCE_DIR}/adapters/iplug2/tests/stub
        ${CMAKE_CURRENT_SOURCE_DIR}/jmremote-client/tests)
    target_link_libraries(jmremote_iplug2_adapter_tests PRIVATE jmremote_iplug2_adapter)
    target_compile_options(jmremote_iplug2_adapter_tests PRIVATE
        $<$<CXX_COMPILER_ID:MSVC>:/utf-8 /W4>
        $<$<NOT:$<CXX_COMPILER_ID:MSVC>>:-Wall -Wextra>)
    add_test(NAME jmremote_iplug2_adapter_tests COMMAND jmremote_iplug2_adapter_tests)
endif()
