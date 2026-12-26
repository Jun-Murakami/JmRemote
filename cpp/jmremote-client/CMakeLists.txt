cmake_minimum_required(VERSION 3.20)
project(jmremote_client VERSION 1.0.0 LANGUAGES CXX)

if(CMAKE_SOURCE_DIR STREQUAL CMAKE_CURRENT_SOURCE_DIR)
    set(JMREMOTE_IS_TOP_LEVEL ON)
else()
    set(JMREMOTE_IS_TOP_LEVEL OFF)
endif()

option(JMREMOTE_BUILD_TESTS "Build jmremote-client unit tests" OFF)
option(JMREMOTE_STRICT_WARNINGS "Compile jmremote-client with /W4 or -Wall -Wextra" ${JMREMOTE_IS_TOP_LEVEL})

add_library(jmremote_client STATIC
    src/Rfc6455.cpp
    src/Json.cpp
    src/Protocol.cpp
    src/ClientImpl.cpp
)
add_library(jmremote::client ALIAS jmremote_client)

target_include_directories(jmremote_client
    PUBLIC
        $<BUILD_INTERFACE:${CMAKE_CURRENT_SOURCE_DIR}/include>
        $<INSTALL_INTERFACE:include>
)

target_compile_features(jmremote_client PUBLIC cxx_std_17)
set_target_properties(jmremote_client PROPERTIES POSITION_INDEPENDENT_CODE ON)

# Sources are UTF-8; without /utf-8 MSVC reads them in the ANSI code page (CP932 on Japanese Windows).
set(JMREMOTE_PRIVATE_OPTIONS $<$<CXX_COMPILER_ID:MSVC>:/utf-8>)
if(JMREMOTE_STRICT_WARNINGS OR JMREMOTE_BUILD_TESTS)
    list(APPEND JMREMOTE_PRIVATE_OPTIONS
        $<$<CXX_COMPILER_ID:MSVC>:/W4>
        $<$<NOT:$<CXX_COMPILER_ID:MSVC>>:-Wall>
        $<$<NOT:$<CXX_COMPILER_ID:MSVC>>:-Wextra>
        $<$<NOT:$<CXX_COMPILER_ID:MSVC>>:-Wpedantic>
    )
endif()
target_compile_options(jmremote_client PRIVATE ${JMREMOTE_PRIVATE_OPTIONS})

if(WIN32)
    target_link_libraries(jmremote_client PRIVATE ws2_32)
endif()

if(JMREMOTE_BUILD_TESTS)
    enable_testing()

    # protocol/ (JSON Schema + fixtures) is the single source of truth for the message shapes.
    get_filename_component(JMREMOTE_PROTOCOL_DIR_DEFAULT "${CMAKE_CURRENT_SOURCE_DIR}/../../protocol" ABSOLUTE)
    set(JMREMOTE_PROTOCOL_DIR "${JMREMOTE_PROTOCOL_DIR_DEFAULT}" CACHE PATH "Path to the JmRemote protocol/ directory")
    if(NOT EXISTS "${JMREMOTE_PROTOCOL_DIR}/fixtures")
        message(FATAL_ERROR "JMREMOTE_PROTOCOL_DIR does not contain fixtures/: ${JMREMOTE_PROTOCOL_DIR}")
    endif()

    function(jmremote_add_test name)
        add_executable(${name} ${ARGN})
        target_link_libraries(${name} PRIVATE jmremote_client)
        # Tests may use the internal detail headers in src/.
        target_include_directories(${name} PRIVATE ${CMAKE_CURRENT_SOURCE_DIR}/src ${CMAKE_CURRENT_SOURCE_DIR}/tests)
        # /Zc:preprocessor: the legacy MSVC preprocessor mangles raw string literals in macro arguments.
        target_compile_options(${name} PRIVATE ${JMREMOTE_PRIVATE_OPTIONS} $<$<CXX_COMPILER_ID:MSVC>:/Zc:preprocessor>)
        target_compile_definitions(${name} PRIVATE $<$<CXX_COMPILER_ID:MSVC>:_CRT_SECURE_NO_WARNINGS>)
        target_compile_definitions(${name} PRIVATE JMREMOTE_PROTOCOL_DIR="${JMREMOTE_PROTOCOL_DIR}")
        add_test(NAME ${name} COMMAND ${name})
    endfunction()

    jmremote_add_test(jmremote_client_tests tests/test_rfc6455.cpp)
    jmremote_add_test(jmremote_json_tests tests/test_json.cpp)
    jmremote_add_test(jmremote_protocol_fixture_tests tests/test_protocol_fixtures.cpp)
    if(UNIX)
        # Uses POSIX sockets and file limits.
        jmremote_add_test(jmremote_connection_tests tests/test_connection.cpp)
    endif()

    # Manual demo against a running hub (not a test: it runs until Ctrl+C).
    add_executable(jmremote_mock_mixcompare_plugin tests/mock_mixcompare_plugin.cpp)
    target_link_libraries(jmremote_mock_mixcompare_plugin PRIVATE jmremote_client)
    target_compile_options(jmremote_mock_mixcompare_plugin PRIVATE $<$<CXX_COMPILER_ID:MSVC>:/utf-8>)
    set_target_properties(jmremote_mock_mixcompare_plugin PROPERTIES OUTPUT_NAME mock_mixcompare_plugin)
endif()
