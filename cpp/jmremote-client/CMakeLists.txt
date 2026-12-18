cmake_minimum_required(VERSION 3.20)
project(jmremote_client VERSION 0.1.0 LANGUAGES CXX)

add_library(jmremote_client STATIC
    src/Rfc6455.cpp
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

if(WIN32)
    target_link_libraries(jmremote_client PRIVATE ws2_32)
endif()

option(JMREMOTE_BUILD_TESTS "Build jmremote-client unit tests" OFF)
if(JMREMOTE_BUILD_TESTS)
    add_executable(jmremote_client_tests tests/test_rfc6455.cpp)
    target_link_libraries(jmremote_client_tests PRIVATE jmremote_client)
endif()
