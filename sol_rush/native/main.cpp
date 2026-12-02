#include "game.hpp"

#include "raylib.h"

#include <array>
#include <cmath>
#include <cstdio>
#include <memory>
#include <string>

#ifndef SOLRUSH_ASSET_DIR
#define SOLRUSH_ASSET_DIR "assets"
#endif

namespace {

using namespace solrush;

constexpr int ScreenWidth = 1280;
constexpr int ScreenHeight = 720;
constexpr Color Ink{16, 18, 22, 255};
constexpr Color Panel{24, 27, 33, 242};
constexpr Color PanelSoft{30, 34, 41, 236};
constexpr Color Red{227, 66, 52, 255};
constexpr Color Muted{165, 171, 181, 255};
constexpr Color White{242, 243, 244, 255};
constexpr Color Cyan{57, 215, 255, 255};
constexpr Color Gold{255, 176, 32, 255};

enum class Screen { Title, Levels, Garage, Race, Results };

struct App {
    Screen screen = Screen::Title;
    std::unique_ptr<Race> race;
    std::array<Model, 3> carModels{};
    std::array<bool, 3> carModelLoaded{};
    int level = 0;
    int car = 0;
    int menuChoice = 0;
    int cameraMode = 0;
    bool paused = false;
    float resultHold = 0;
};

Vector3 ToVector(const RoadPoint& p, float yOffset = 0) {
    return {p.x, p.y + yOffset, p.z};
}

void DrawTextCentered(const char* text, int y, int fontSize, Color color) {
    DrawText(text, (GetScreenWidth() - MeasureText(text, fontSize)) / 2, y, fontSize, color);
}

void DrawPanel(Rectangle rect, Color color = Panel) {
    DrawRectangleRounded(rect, 0.06f, 8, color);
    DrawRectangleRoundedLines(rect, 0.06f, 8, Color{64, 69, 78, 255});
}

Rectangle DrawButton(const char* text, Rectangle rect, bool active) {
    DrawRectangleRounded(rect, 0.08f, 8, active ? Red : PanelSoft);
    DrawRectangleRoundedLines(rect, 0.08f, 8, active ? Red : Color{72, 77, 87, 255});
    const int size = 20;
    DrawText(text, static_cast<int>(rect.x + 18),
             static_cast<int>(rect.y + (rect.height - size) * 0.5f), size, White);
    return rect;
}

bool ButtonPressed(Rectangle rect) {
    return IsMouseButtonPressed(MOUSE_BUTTON_LEFT) &&
           CheckCollisionPointRec(GetMousePosition(), rect);
}

void DrawLogo(int y, int size) {
    const char* sol = "SOL";
    const char* rush = "RUSH";
    const int full = MeasureText(sol, size) + MeasureText(rush, size);
    const int x = (GetScreenWidth() - full) / 2;
    DrawText(sol, x, y, size, White);
    DrawText(rush, x + MeasureText(sol, size), y, size, Red);
}

void BeginRace(App& app) {
    app.race = std::make_unique<Race>(Levels[static_cast<std::size_t>(app.level)],
                                      StatsForCar(app.car), app.car);
    app.screen = Screen::Race;
    app.paused = false;
    app.cameraMode = 0;
}

void ResetPlayer(App& app) {
    if (!app.race) return;
    const auto& road = app.race->Road();
    auto& player = app.race->Player();
    const float s = player.progress;
    float lateral = 0;
    const float projected = road.Project(player.x, player.z, s, lateral);
    const auto point = road.At(projected, Clamp(lateral, -7, 7));
    player.x = point.x;
    player.y = point.y;
    player.z = point.z;
    player.heading = point.heading;
    player.vx = std::sin(point.heading) * 7.0f;
    player.vz = std::cos(point.heading) * 7.0f;
    player.drifting = false;
}

void LoadCarModels(App& app) {
    const std::array<std::string, 3> files{{
        std::string(SOLRUSH_ASSET_DIR) + "/cars/veloce.glb",
        std::string(SOLRUSH_ASSET_DIR) + "/cars/corsa.glb",
        std::string(SOLRUSH_ASSET_DIR) + "/cars/toro.glb",
    }};
    for (std::size_t i = 0; i < files.size(); ++i) {
        app.carModels[i] = LoadModel(files[i].c_str());
        app.carModelLoaded[i] = app.carModels[i].meshCount > 0;
    }
}

void UnloadCarModels(App& app) {
    for (std::size_t i = 0; i < app.carModels.size(); ++i)
        if (app.carModelLoaded[i]) UnloadModel(app.carModels[i]);
}

void DrawCar(App& app, const Car& car, Color tint, float scale = 1.0f) {
    const Vector3 position{car.x, car.y + 0.15f, car.z};
    const float angle = car.heading * RAD2DEG;
    const std::size_t modelIndex = static_cast<std::size_t>(
        car.isPlayer ? app.car : ((app.car + (car.progress > app.race->Player().progress ? 1 : 2)) % 3));
    if (app.carModelLoaded[modelIndex]) {
        DrawModelEx(app.carModels[modelIndex], position, {0, 1, 0}, angle, {scale, scale, scale}, tint);
    } else {
        DrawCube(position, 2.0f, 0.8f, 4.2f, tint);
        DrawCube({position.x, position.y + 0.48f, position.z - 0.25f},
                 1.6f, 0.45f, 2.0f, Color{32, 36, 44, 255});
    }
}

void DrawRoad(const Track& track, const Level& level) {
    const auto& points = track.Samples();
    const std::size_t stride = points.size() > 900 ? 2 : 1;
    const Color ground = level.name == Levels[7].name
        ? Color{202, 211, 220, 255} : Color{68, 87, 49, 255};
    DrawPlane({0, -2.0f, 0}, {6000, 6000}, ground);
    for (std::size_t i = 0; i + stride < points.size(); i += stride) {
        const std::size_t next = (i + stride) % points.size();
        const float s0 = static_cast<float>(i) * 4.0f;
        const float s1 = static_cast<float>(next) * 4.0f;
        const RoadPoint left0 = track.At(s0, -12.0f);
        const RoadPoint right0 = track.At(s0, 12.0f);
        const RoadPoint left1 = track.At(s1, -12.0f);
        const RoadPoint right1 = track.At(s1, 12.0f);
        const RoadPoint roadLeft0 = track.At(s0, -9.0f);
        const RoadPoint roadRight0 = track.At(s0, 9.0f);
        const RoadPoint roadLeft1 = track.At(s1, -9.0f);
        const RoadPoint roadRight1 = track.At(s1, 9.0f);
        DrawTriangle3D(ToVector(left0), ToVector(left1), ToVector(roadLeft0, 0.06f),
                       Color{116, 105, 86, 255});
        DrawTriangle3D(ToVector(left1), ToVector(roadLeft1, 0.06f), ToVector(roadLeft0, 0.06f),
                       Color{116, 105, 86, 255});
        DrawTriangle3D(ToVector(roadLeft0, 0.04f), ToVector(roadLeft1, 0.04f),
                       ToVector(roadRight0, 0.04f), Color{86, 84, 82, 255});
        DrawTriangle3D(ToVector(roadLeft1, 0.04f), ToVector(roadRight1, 0.04f),
                       ToVector(roadRight0, 0.04f), Color{86, 84, 82, 255});
        DrawTriangle3D(ToVector(roadRight0), ToVector(roadRight1), ToVector(right0, 0.06f),
                       Color{116, 105, 86, 255});
        DrawTriangle3D(ToVector(roadRight1), ToVector(right1), ToVector(right0, 0.06f),
                       Color{116, 105, 86, 255});
        if ((i / stride) % 4 == 0) {
            const auto marker0 = track.At(s0, 0);
            const auto marker1 = track.At(s1, 0);
            DrawLine3D(ToVector(marker0, 0.09f), ToVector(marker1, 0.09f),
                       Color{189, 185, 177, 175});
        }
    }

    const std::size_t sceneryStep = std::max<std::size_t>(1, points.size() / 100);
    for (std::size_t i = 0; i < points.size(); i += sceneryStep) {
        const float s = static_cast<float>(i) * 4.0f;
        for (const float side : {-1.0f, 1.0f}) {
            const auto tree = track.At(s, side * (18.0f + static_cast<float>(i % 7)));
            if (level.name == Levels[0].name || level.name == Levels[4].name ||
                level.name == Levels[11].name) {
                DrawCube({tree.x, tree.y + 4.5f, tree.z}, 2.3f, 9.0f, 2.3f,
                         Color{57, 61, 70, 255});
                DrawCube({tree.x, tree.y + 9.3f, tree.z}, 2.5f, 0.25f, 2.5f, Gold);
            } else {
                DrawCylinder({tree.x, tree.y + 1.6f, tree.z}, 0.5f, 0.7f, 3.2f, 7,
                             Color{88, 65, 43, 255});
                DrawCylinder({tree.x, tree.y + 4.0f, tree.z}, 0.1f, 2.5f, 5.5f, 7,
                             level.name == Levels[7].name ? Color{226, 234, 241, 255}
                                                         : Color{43, 97, 51, 255});
            }
        }
    }
}

void DrawSpeedometer(const Car& player) {
    const int x = GetScreenWidth() - 150;
    const int y = GetScreenHeight() - 148;
    DrawCircle(x, y, 92, Color{12, 14, 18, 205});
    DrawCircleLines(x, y, 92, Color{82, 88, 98, 255});
    const int speed = static_cast<int>(std::round(player.Speed() * 3.6f));
    const char* value = TextFormat("%03d", speed);
    DrawText(value, x - MeasureText(value, 34) / 2, y - 25, 34, White);
    DrawText("KM/H", x - 27, y + 15, 13, Muted);
    const char* gear = TextFormat("%d", player.Speed() < 1 ? 1 :
                                   std::min(7, 1 + static_cast<int>(player.Speed() / 35)));
    DrawText(TextFormat("GEAR %s", gear), x - 37, y + 42, 12, Red);
}

void DrawMinimap(const Race& race) {
    const Rectangle box{22, static_cast<float>(GetScreenHeight() - 188), 150, 150};
    DrawRectangleRounded(box, 0.08f, 8, Color{12, 14, 18, 205});
    DrawRectangleRoundedLines(box, 0.08f, 8, Color{95, 101, 111, 255});
    const auto& samples = race.Road().Samples();
    float minX = samples.front().x, maxX = minX;
    float minZ = samples.front().z, maxZ = minZ;
    for (const auto& p : samples) {
        minX = std::min(minX, p.x); maxX = std::max(maxX, p.x);
        minZ = std::min(minZ, p.z); maxZ = std::max(maxZ, p.z);
    }
    const float scale = 116.0f / std::max(maxX - minX, maxZ - minZ);
    const float ox = box.x + (box.width - (maxX - minX) * scale) * 0.5f - minX * scale;
    const float oy = box.y + (box.height - (maxZ - minZ) * scale) * 0.5f - minZ * scale;
    for (std::size_t i = 0; i + 1 < samples.size(); i += 4) {
        DrawLine(static_cast<int>(ox + samples[i].x * scale),
                 static_cast<int>(oy + samples[i].z * scale),
                 static_cast<int>(ox + samples[i + 1].x * scale),
                 static_cast<int>(oy + samples[i + 1].z * scale), Muted);
    }
    const auto& player = race.Player();
    DrawCircle(static_cast<int>(ox + player.x * scale), static_cast<int>(oy + player.z * scale),
               4, Red);
}

void DrawHud(const App& app) {
    const auto& race = *app.race;
    const auto& player = race.Player();
    const auto& level = Levels[static_cast<std::size_t>(app.level)];
    DrawRectangle(0, 0, GetScreenWidth(), 102, Color{12, 14, 18, 220});
    DrawText(TextFormat("LEVEL %02d", app.level + 1), 24, 17, 15, Muted);
    DrawText(level.name, 24, 41, 22, White);
    DrawText(TextFormat("%02d:%05.2f", static_cast<int>(race.Time() / 60),
                        std::fmod(race.Time(), 60.0f)), 24, 72, 18, White);
    DrawText(TextFormat("LAP  %d / %d", race.Lap(), race.LapCount()),
             GetScreenWidth() / 2 - 60, 25, 20, White);
    DrawText(TextFormat("NITRO %d%%", static_cast<int>(player.nitro * 100)),
             GetScreenWidth() / 2 - 60, 57, 16, Muted);
    DrawRectangle(GetScreenWidth() / 2 + 38, 63, 130, 9, Color{55, 59, 67, 255});
    DrawRectangle(GetScreenWidth() / 2 + 38, 63,
                  static_cast<int>(130 * player.nitro), 9, Red);
    DrawText(TextFormat("POSITION  %d / 3",
                        1 + static_cast<int>(player.progress < race.Rivals()[0].progress) +
                            static_cast<int>(player.progress < race.Rivals()[1].progress)),
             GetScreenWidth() - 190, 31, 16, White);
    DrawText("P / ESC  PAUSE", GetScreenWidth() - 190, 62, 12, Muted);
    DrawMinimap(race);
    DrawSpeedometer(player);
    if (!race.Started()) {
        const int seconds = std::max(1, static_cast<int>(std::ceil(race.Countdown())));
        DrawTextCentered(TextFormat("%d", seconds), GetScreenHeight() / 2 - 68, 100, Red);
    } else if (race.Finished()) {
        DrawPanel({GetScreenWidth() / 2.0f - 230, GetScreenHeight() / 2.0f - 110,
                   460, 220});
        DrawTextCentered("FINISH", GetScreenHeight() / 2 - 78, 40, Red);
        DrawTextCentered("RACE COMPLETE", GetScreenHeight() / 2 - 18, 20, White);
        DrawTextCentered("ENTER  CONTINUE     R  RETRY", GetScreenHeight() / 2 + 48, 15, Muted);
    }
}

void DrawTitle(App& app) {
    ClearBackground(Ink);
    DrawRectangleGradientV(0, 0, GetScreenWidth(), GetScreenHeight(),
                           Color{32, 35, 42, 255}, Ink);
    DrawLogo(GetScreenHeight() / 2 - 160, 76);
    DrawTextCentered("GRAND PRIX", GetScreenHeight() / 2 - 65, 18, Muted);
    const float buttonX = GetScreenWidth() / 2.0f - 150;
    const std::array<const char*, 3> labels{{"START", "GARAGE", "QUIT"}};
    std::array<Rectangle, 3> buttons{};
    for (int i = 0; i < 3; ++i) {
        buttons[static_cast<std::size_t>(i)] =
            DrawButton(labels[static_cast<std::size_t>(i)],
                       {buttonX, GetScreenHeight() / 2.0f + i * 58.0f, 300, 46},
                       app.menuChoice == i);
    }
    DrawTextCentered("ARROWS / WASD NAVIGATE     ENTER SELECT", GetScreenHeight() - 56, 14, Muted);
    if (IsKeyPressed(KEY_UP) || IsKeyPressed(KEY_W))
        app.menuChoice = (app.menuChoice + 2) % 3;
    if (IsKeyPressed(KEY_DOWN) || IsKeyPressed(KEY_S))
        app.menuChoice = (app.menuChoice + 1) % 3;
    if (IsKeyPressed(KEY_ENTER) || IsKeyPressed(KEY_SPACE) || ButtonPressed(buttons[0])) {
        if (app.menuChoice == 0) app.screen = Screen::Levels;
        else if (app.menuChoice == 1) app.screen = Screen::Garage;
        else CloseWindow();
    }
    if (ButtonPressed(buttons[1])) app.screen = Screen::Garage;
    if (ButtonPressed(buttons[2])) CloseWindow();
}

void DrawLevelSelect(App& app) {
    ClearBackground(Ink);
    DrawRectangleGradientV(0, 0, GetScreenWidth(), GetScreenHeight(),
                           Color{32, 35, 42, 255}, Ink);
    DrawText("SELECT LEVEL", 48, 36, 30, White);
    DrawText("12 TRACKS  /  3 CARS  /  ALWAYS YOU AGAINST TWO RIVALS",
             50, 78, 14, Muted);
    const int columns = 3;
    const float width = 365, height = 126, gap = 18;
    const float startX = (GetScreenWidth() - (columns * width + (columns - 1) * gap)) * 0.5f;
    const float startY = 125;
    std::array<Rectangle, 12> cards{};
    for (int i = 0; i < 12; ++i) {
        const int row = i / columns, column = i % columns;
        Rectangle rect{startX + column * (width + gap), startY + row * (height + 15),
                       width, height};
        cards[static_cast<std::size_t>(i)] = rect;
        const bool selected = i == app.level;
        DrawPanel(rect, selected ? Color{49, 30, 31, 248} : Panel);
        if (selected) DrawRectangle(static_cast<int>(rect.x), static_cast<int>(rect.y),
                                    4, static_cast<int>(rect.height), Red);
        DrawText(TextFormat("LEVEL %02d", i + 1), static_cast<int>(rect.x + 18),
                 static_cast<int>(rect.y + 12), 13, Muted);
        DrawText(Levels[static_cast<std::size_t>(i)].name, static_cast<int>(rect.x + 18),
                 static_cast<int>(rect.y + 37), 19, White);
        DrawText(Levels[static_cast<std::size_t>(i)].location, static_cast<int>(rect.x + 18),
                 static_cast<int>(rect.y + 70), 12, Muted);
        DrawText(Levels[static_cast<std::size_t>(i)].circuit ? "CIRCUIT" : "SPRINT",
                 static_cast<int>(rect.x + 18), static_cast<int>(rect.y + 96), 12, Red);
        if (ButtonPressed(rect)) { app.level = i; app.screen = Screen::Garage; }
    }
    DrawTextCentered("ARROWS / WASD SELECT     ENTER CONTINUE     ESC BACK",
                     GetScreenHeight() - 37, 14, Muted);
    if (IsKeyPressed(KEY_LEFT) || IsKeyPressed(KEY_A)) app.level = (app.level + 11) % 12;
    if (IsKeyPressed(KEY_RIGHT) || IsKeyPressed(KEY_D)) app.level = (app.level + 1) % 12;
    if (IsKeyPressed(KEY_UP) || IsKeyPressed(KEY_W)) app.level = (app.level + 9) % 12;
    if (IsKeyPressed(KEY_DOWN) || IsKeyPressed(KEY_S)) app.level = (app.level + 3) % 12;
    if (IsKeyPressed(KEY_ENTER)) app.screen = Screen::Garage;
    if (IsKeyPressed(KEY_ESCAPE)) app.screen = Screen::Title;
}

void DrawGarage(App& app) {
    ClearBackground(Ink);
    DrawRectangleGradientV(0, 0, GetScreenWidth(), GetScreenHeight(),
                           Color{32, 35, 42, 255}, Ink);
    DrawText("GARAGE", 48, 34, 30, White);
    DrawText("SELECT YOUR CAR", 50, 74, 14, Muted);
    const std::array<const char*, 3> names{{
        "AURION VELOCE", "LINCE GT", "FURIA ROADSTER",
    }};
    const std::array<const char*, 3> stats{{"S1  /  80 KM/H  /  14.5 ACCEL",
                                            "S1  /  82 KM/H  /  15.5 ACCEL",
                                            "S2  /  86 KM/H  /  16.5 ACCEL"}};
    const std::array<Color, 3> paints{{Red, Cyan, Gold}};
    for (int i = 0; i < 3; ++i) {
        const Rectangle rect{120.0f + i * 350.0f, 160, 320, 340};
        DrawPanel(rect, app.car == i ? Color{49, 30, 31, 248} : Panel);
        DrawCircle(static_cast<int>(rect.x + rect.width / 2), 285, 72,
                   Color{paints[i].r, paints[i].g, paints[i].b, 80});
        DrawText(names[i], static_cast<int>(rect.x + 25), 395, 20, White);
        DrawText(stats[i], static_cast<int>(rect.x + 25), 430, 12, Muted);
        DrawText(app.car == i ? "SELECTED" : "SELECT",
                 static_cast<int>(rect.x + 25), 470, 13, app.car == i ? Red : Muted);
        if (ButtonPressed(rect)) app.car = i;
    }
    DrawTextCentered("LEFT / RIGHT CHOOSE CAR     ENTER START     ESC BACK",
                     GetScreenHeight() - 37, 14, Muted);
    if (IsKeyPressed(KEY_LEFT) || IsKeyPressed(KEY_A)) app.car = (app.car + 2) % 3;
    if (IsKeyPressed(KEY_RIGHT) || IsKeyPressed(KEY_D)) app.car = (app.car + 1) % 3;
    if (IsKeyPressed(KEY_ENTER)) BeginRace(app);
    if (IsKeyPressed(KEY_ESCAPE)) app.screen = Screen::Levels;
}

void DrawPause(App& app) {
    DrawRectangle(0, 0, GetScreenWidth(), GetScreenHeight(), Color{0, 0, 0, 170});
    DrawPanel({GetScreenWidth() / 2.0f - 180, GetScreenHeight() / 2.0f - 145, 360, 290});
    DrawTextCentered("PAUSED", GetScreenHeight() / 2 - 108, 34, White);
    const std::array<const char*, 3> labels{{"RESUME", "RESTART RACE", "QUIT TO MENU"}};
    std::array<Rectangle, 3> buttons{};
    for (int i = 0; i < 3; ++i)
        buttons[static_cast<std::size_t>(i)] =
            DrawButton(labels[static_cast<std::size_t>(i)],
                       {GetScreenWidth() / 2.0f - 140, GetScreenHeight() / 2.0f - 55 + i * 58.0f,
                        280, 44}, app.menuChoice == i);
    if (IsKeyPressed(KEY_UP)) app.menuChoice = (app.menuChoice + 2) % 3;
    if (IsKeyPressed(KEY_DOWN)) app.menuChoice = (app.menuChoice + 1) % 3;
    if (IsKeyPressed(KEY_ESCAPE) || IsKeyPressed(KEY_P)) {
        app.paused = false;
        return;
    }
    for (int i = 0; i < 3; ++i)
        if (ButtonPressed(buttons[static_cast<std::size_t>(i)])) app.menuChoice = i;
    if (IsKeyPressed(KEY_ENTER) || IsMouseButtonPressed(MOUSE_BUTTON_LEFT)) {
        if (app.menuChoice == 0) app.paused = false;
        else if (app.menuChoice == 1) BeginRace(app);
        else { app.screen = Screen::Title; app.race.reset(); app.paused = false; }
    }
}

void DrawRace(App& app) {
    auto& race = *app.race;
    const auto& level = Levels[static_cast<std::size_t>(app.level)];
    const auto& player = race.Player();
    const float lookDistance = app.cameraMode == 2 ? -1.5f : 7.5f;
    const auto look = race.Road().At(player.progress + lookDistance);
    Camera3D camera{};
    camera.position = {
        player.x - std::sin(player.heading) * lookDistance,
        player.y + (app.cameraMode == 2 ? 1.5f : 5.5f),
        player.z - std::cos(player.heading) * lookDistance,
    };
    camera.target = {look.x, look.y + 1.0f, look.z};
    camera.up = {0, 1, 0};
    camera.fovy = app.cameraMode == 2 ? 75.0f : 64.0f;
    camera.projection = CAMERA_PERSPECTIVE;
    BeginMode3D(camera);
    DrawRoad(race.Road(), level);
    for (const auto& rival : race.Rivals()) DrawCar(app, rival, Cyan, 1.0f);
    DrawCar(app, player, White, 1.0f);
    EndMode3D();
    DrawHud(app);
    if (app.paused) DrawPause(app);
}

} // namespace

int main() {
    SetConfigFlags(FLAG_MSAA_4X_HINT | FLAG_WINDOW_RESIZABLE);
    InitWindow(ScreenWidth, ScreenHeight, "SOL RUSH — GRAND PRIX");
    SetTargetFPS(60);
    SetExitKey(KEY_NULL);

    App app;
    LoadCarModels(app);
    while (!WindowShouldClose()) {
        const float dt = GetFrameTime();
        if (app.screen == Screen::Race && app.race) {
            if (IsKeyPressed(KEY_P) || IsKeyPressed(KEY_ESCAPE)) app.paused = !app.paused;
            if (!app.paused && !app.race->Finished()) {
                if (IsKeyPressed(KEY_C)) app.cameraMode = (app.cameraMode + 1) % 3;
                if (IsKeyPressed(KEY_R)) ResetPlayer(app);
                Input input;
                input.steer = static_cast<float>(IsKeyDown(KEY_RIGHT) || IsKeyDown(KEY_D)) -
                              static_cast<float>(IsKeyDown(KEY_LEFT) || IsKeyDown(KEY_A));
                input.throttle = (IsKeyDown(KEY_UP) || IsKeyDown(KEY_W)) ? 1.0f : 0.72f;
                input.brake = (IsKeyDown(KEY_DOWN) || IsKeyDown(KEY_S)) ? 1.0f : 0.0f;
                input.driftTap = IsKeyPressed(KEY_SPACE);
                input.nitroTap = IsKeyPressed(KEY_LEFT_SHIFT) || IsKeyPressed(KEY_N);
                app.race->Update(dt, input);
            }
            if (app.race->Finished() &&
                (IsKeyPressed(KEY_ENTER) || IsKeyPressed(KEY_R))) {
                if (IsKeyPressed(KEY_R)) BeginRace(app);
                else { app.screen = Screen::Results; app.resultHold = 0; }
            }
        } else if (app.screen == Screen::Results) {
            app.resultHold += dt;
            if (IsKeyPressed(KEY_ENTER) || IsKeyPressed(KEY_ESCAPE)) {
                app.screen = Screen::Levels;
                app.race.reset();
            }
        }

        BeginDrawing();
        ClearBackground(Ink);
        switch (app.screen) {
            case Screen::Title: DrawTitle(app); break;
            case Screen::Levels: DrawLevelSelect(app); break;
            case Screen::Garage: DrawGarage(app); break;
            case Screen::Race: DrawRace(app); break;
            case Screen::Results: {
                DrawRace(app);
                DrawRectangle(0, 0, GetScreenWidth(), GetScreenHeight(), Color{0, 0, 0, 190});
                DrawPanel({GetScreenWidth() / 2.0f - 250, GetScreenHeight() / 2.0f - 150,
                           500, 300});
                DrawTextCentered("FINISH", GetScreenHeight() / 2 - 112, 42, Red);
                DrawTextCentered("RACE COMPLETE", GetScreenHeight() / 2 - 46, 22, White);
                DrawTextCentered(TextFormat("TIME  %02d:%05.2f",
                    static_cast<int>(app.race->Time() / 60),
                    std::fmod(app.race->Time(), 60.0f)),
                    GetScreenHeight() / 2 + 4, 20, White);
                DrawTextCentered("ENTER  RETURN TO LEVELS", GetScreenHeight() / 2 + 82, 14, Muted);
                break;
            }
        }
        EndDrawing();
    }

    UnloadCarModels(app);
    CloseWindow();
    return 0;
}
