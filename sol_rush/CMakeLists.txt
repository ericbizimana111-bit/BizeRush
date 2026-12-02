cmake_minimum_required(VERSION 3.20)
project(sol_rush LANGUAGES CXX)

include(CTest)
option(SOLRUSH_BUILD_APP "Build the native raylib game" ON)

add_executable(sol_rush_engine_tests native/tests.cpp)
target_compile_features(sol_rush_engine_tests PRIVATE cxx_std_17)
target_include_directories(sol_rush_engine_tests PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}/native")
add_test(NAME sol_rush_engine_tests COMMAND sol_rush_engine_tests)

if(SOLRUSH_BUILD_APP)
    find_package(raylib 5.0 QUIET)
    if(NOT raylib_FOUND)
        message(FATAL_ERROR
            "raylib 5.0 or newer is required. Install raylib and GLFW development "
            "packages (Ubuntu: sudo apt install libraylib-dev libglfw3-dev), then "
            "rerun CMake. CMake will not download dependencies in the background."
        )
    endif()

    add_executable(sol_rush native/main.cpp)
    target_compile_features(sol_rush PRIVATE cxx_std_17)
    target_include_directories(sol_rush PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}/native")
    target_link_libraries(sol_rush PRIVATE raylib)
    find_library(SOLRUSH_GLFW_LIBRARY NAMES glfw
        HINTS "${CMAKE_CURRENT_SOURCE_DIR}/build/local-packages/root/usr/lib/x86_64-linux-gnu"
    )
    if(SOLRUSH_GLFW_LIBRARY)
        target_link_libraries(sol_rush PRIVATE "${SOLRUSH_GLFW_LIBRARY}")
        target_link_options(sol_rush PRIVATE "LINKER:--no-as-needed")
        get_filename_component(SOLRUSH_GLFW_LIBRARY_DIR "${SOLRUSH_GLFW_LIBRARY}" DIRECTORY)
        set_property(TARGET sol_rush APPEND PROPERTY BUILD_RPATH "${SOLRUSH_GLFW_LIBRARY_DIR}")
    endif()
    get_target_property(SOLRUSH_RAYLIB_LIBRARY raylib IMPORTED_LOCATION_RELEASE)
    if(SOLRUSH_RAYLIB_LIBRARY)
        get_filename_component(SOLRUSH_RAYLIB_LIBRARY_DIR "${SOLRUSH_RAYLIB_LIBRARY}" DIRECTORY)
        set_property(TARGET sol_rush APPEND PROPERTY BUILD_RPATH "${SOLRUSH_RAYLIB_LIBRARY_DIR}")
    endif()
    target_compile_definitions(sol_rush PRIVATE
        SOLRUSH_ASSET_DIR="${CMAKE_CURRENT_SOURCE_DIR}/assets"
    )
    if(MSVC)
        target_compile_options(sol_rush PRIVATE /W4 /permissive-)
    else()
        target_compile_options(sol_rush PRIVATE -Wall -Wextra -Wpedantic)
    endif()
endif()
