# Entry point for plugins that take JmRemote with FetchContent (docs/04 §1, ADR-08):
#
#   FetchContent_Declare(jmremote GIT_REPOSITORY <url> GIT_TAG <tag> SOURCE_SUBDIR cpp)
#   FetchContent_MakeAvailable(jmremote)
#   target_link_libraries(MyPlugin PRIVATE jmremote::juce_adapter)   # or jmremote::client
#
# For local development, point FetchContent at a checkout instead of the tag:
#   -DFETCHCONTENT_SOURCE_DIR_JMREMOTE=<path to JmRemote>
cmake_minimum_required(VERSION 3.20)
project(jmremote_cpp VERSION 0.1.0 LANGUAGES CXX)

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
