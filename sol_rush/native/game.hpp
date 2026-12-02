#pragma once

#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <limits>
#include <string>
#include <vector>

namespace solrush {

constexpr float Pi = 3.14159265358979323846f;
constexpr float Step = 1.0f / 120.0f;

inline float Clamp(float value, float low, float high) {
    return std::max(low, std::min(value, high));
}

inline float WrapAngle(float angle) {
    while (angle > Pi) angle -= 2.0f * Pi;
    while (angle < -Pi) angle += 2.0f * Pi;
    return angle;
}

inline float Damp(float from, float to, float rate, float dt) {
    return from + (to - from) * (1.0f - std::exp(-rate * dt));
}

struct Level {
    const char* name;
    const char* location;
    bool circuit;
    int laps;
    float length;
    float radius;
    float complexity;
    float minRadius;
    float hills;
    float difficulty;
    std::uint32_t seed;
};

inline constexpr std::array<Level, 12> Levels{{
    {"Sol Rush Stadium", "PROFESSIONAL RACING STADIUM", true, 3, 0, 270, 9, 110, 0.6f, 0.0f, 0x11a27u},
    {"Sierra Mountain Circuit", "MOUNTAIN CIRCUIT", true, 3, 0, 360, 12, 85, 9, 0.25f, 0x22b38u},
    {"Costa Hill Country", "HILLY COUNTRYSIDE", false, 1, 5800, 0, 1.15f, 78, 16, 0.45f, 0x33c49u},
    {"Cañón Night Circuit", "NIGHT RACING CIRCUIT", true, 3, 0, 390, 15, 66, 8, 0.65f, 0x44d5au},
    {"Metrópoli Grand Prix", "CITY STADIUM CIRCUIT", true, 3, 0, 360, 18, 56, 4, 0.85f, 0x55e6bu},
    {"Selva Verde Ultimate", "EXPERT JUNGLE SPRINT", false, 1, 7200, 0, 1.3f, 60, 18, 1.0f, 0x66f7cu},
    {"Vista Boulevard", "DOWNTOWN STREET CIRCUIT", true, 3, 0, 380, 15, 60, 3, 0.9f, 0x7708du},
    {"Snowline Pass", "SNOWY MOUNTAIN PASS", false, 1, 6400, 0, 1.25f, 62, 22, 0.95f, 0x8819eu},
    {"Sunset Highway", "DESERT HIGHWAY", false, 1, 8200, 0, 0.9f, 95, 10, 1.0f, 0x992afu},
    {"Harbour Lights", "COASTAL NIGHT CIRCUIT", true, 3, 0, 420, 16, 58, 6, 1.05f, 0xaa3b01u},
    {"Neon Downtown", "DOWNTOWN NIGHT CIRCUIT", true, 3, 0, 370, 18, 54, 3, 1.1f, 0xbb4c12u},
    {"Championship Final", "SOL RUSH ARENA", true, 4, 0, 340, 17, 52, 4, 1.15f, 0xcc5d23u},
}};

struct Vec2 {
    float x = 0;
    float z = 0;
};

struct RoadPoint {
    float x = 0, y = 0, z = 0;
    float tx = 0, tz = 1;
    float heading = 0;
    float curvature = 0;
};

class Track {
public:
    explicit Track(const Level& level) : level_(level) {
        closed_ = level.circuit;
        length_ = closed_ ? 2.0f * Pi * level.radius * (1.0f + 0.12f * level.complexity / 18.0f)
                          : level.length;
        length_ = std::round(length_ / sampleSpacing_) * sampleSpacing_;
        count_ = static_cast<int>(std::round(length_ / sampleSpacing_)) + (closed_ ? 0 : 1);
        samples_.resize(static_cast<std::size_t>(count_));
        Build();
    }

    float Length() const { return length_; }
    float RoadHalfWidth() const { return 9.0f; }
    bool Closed() const { return closed_; }
    const std::vector<RoadPoint>& Samples() const { return samples_; }
    float StartS() const { return closed_ ? length_ - 14.0f : 100.0f; }
    float FinishS() const { return closed_ ? length_ : length_ - 140.0f; }

    RoadPoint At(float s, float lateral = 0) const {
        if (closed_) {
            s = std::fmod(s, length_);
            if (s < 0) s += length_;
        } else {
            s = Clamp(s, 0.0f, length_);
        }
        const float index = s / sampleSpacing_;
        const int i0 = std::min(static_cast<int>(index), count_ - 1);
        const int i1 = closed_ ? (i0 + 1) % count_ : std::min(i0 + 1, count_ - 1);
        const float t = index - static_cast<float>(i0);
        RoadPoint p;
        p.x = Lerp(samples_[i0].x, samples_[i1].x, t);
        p.y = Lerp(samples_[i0].y, samples_[i1].y, t);
        p.z = Lerp(samples_[i0].z, samples_[i1].z, t);
        p.heading = WrapAngle(samples_[i0].heading +
                              WrapAngle(samples_[i1].heading - samples_[i0].heading) * t);
        p.tx = std::sin(p.heading);
        p.tz = std::cos(p.heading);
        p.curvature = Lerp(samples_[i0].curvature, samples_[i1].curvature, t);
        p.x -= p.tz * lateral;
        p.z += p.tx * lateral;
        return p;
    }

    float CurvatureAt(float s) const {
        return At(s).curvature;
    }

    float Project(float x, float z, float hint, float& lateral) const {
        int best = 0;
        float bestDistance = std::numeric_limits<float>::max();
        const int hintIndex = static_cast<int>(std::round(hint / sampleSpacing_));
        for (int i = 0; i < count_; ++i) {
            const auto& p = samples_[i];
            const float dx = x - p.x;
            const float dz = z - p.z;
            const float d2 = dx * dx + dz * dz;
            if (d2 < bestDistance) {
                bestDistance = d2;
                best = i;
            }
        }
        (void)hintIndex;
        const auto& p = samples_[best];
        lateral = (x - p.x) * -p.tz + (z - p.z) * p.tx;
        return static_cast<float>(best) * sampleSpacing_;
    }

private:
    static float Lerp(float a, float b, float t) { return a + (b - a) * t; }

    void Build() {
        std::uint32_t state = level_.seed;
        auto random = [&state]() {
            state += 0x6D2B79F5u;
            std::uint32_t t = state;
            t = (t ^ (t >> 15)) * (t | 1u);
            t ^= t + (t ^ (t >> 7)) * (t | 61u);
            return static_cast<float>(t ^ (t >> 14)) / 4294967296.0f;
        };
        std::vector<float> curvature(static_cast<std::size_t>(count_), 0);
        const float base = closed_ ? 2.0f * Pi / length_ : 0.0f;
        for (int i = 0; i < count_; ++i) {
            const float u = static_cast<float>(i) / static_cast<float>(count_);
            if (closed_) {
                float shape = 1.0f;
                for (int j = 1; j <= 5; ++j) {
                    const float frequency = static_cast<float>(j + (random() < 0.5f ? 0 : 1));
                    const float amplitude = (0.12f + level_.complexity * 0.018f) /
                                            static_cast<float>(j * 2);
                    shape += amplitude * std::sin(2.0f * Pi * frequency * u + random() * 2.0f * Pi);
                }
                curvature[static_cast<std::size_t>(i)] = base * shape;
            } else {
                const float wave = std::sin(u * 2.0f * Pi * 3.0f + random() * 0.5f);
                curvature[static_cast<std::size_t>(i)] =
                    std::abs(wave) > 0.78f
                        ? std::copysign(std::min(1.0f / level_.minRadius, 0.006f) * level_.complexity,
                                        wave)
                        : 0.0f;
            }
        }
        if (closed_) {
            float total = 0;
            for (float k : curvature) total += k * sampleSpacing_;
            const float fix = (2.0f * Pi - total) / length_;
            for (float& k : curvature) k += fix;
        }

        float heading = 0, x = 0, z = 0;
        const float amplitude = std::min(30.0f, level_.hills * (closed_ ? 0.55f : 0.75f));
        const float phaseA = random() * 2.0f * Pi;
        const float phaseB = random() * 2.0f * Pi;
        for (int i = 0; i < count_; ++i) {
            const float s = static_cast<float>(i) * sampleSpacing_;
            auto& p = samples_[static_cast<std::size_t>(i)];
            p.x = x;
            p.z = z;
            p.heading = heading;
            p.tx = std::sin(heading);
            p.tz = std::cos(heading);
            p.curvature = curvature[static_cast<std::size_t>(i)];
            const float u = s / length_;
            const float hill = amplitude *
                (0.67f * std::sin(u * 2.0f * Pi + phaseA) +
                 0.33f * std::sin(u * 4.0f * Pi + phaseB));
            const float flatStart = closed_ ? 0.0f : 100.0f;
            const bool nearStart = s < flatStart + 180.0f;
            const bool nearFinish = !closed_ && s > FinishS() - 130.0f;
            p.y = nearStart || nearFinish ? 0.0f : hill;
            const float nextCurvature = curvature[static_cast<std::size_t>(
                closed_ ? (i + 1) % count_ : std::min(i + 1, count_ - 1))];
            const float average = 0.5f * (p.curvature + nextCurvature);
            heading = WrapAngle(heading + average * sampleSpacing_);
            x += std::sin(heading - average * sampleSpacing_ * 0.5f) * sampleSpacing_;
            z += std::cos(heading - average * sampleSpacing_ * 0.5f) * sampleSpacing_;
        }
        if (closed_) {
            const float dx = samples_[0].x - x;
            const float dz = samples_[0].z - z;
            for (int i = 0; i < count_; ++i) {
                const float t = static_cast<float>(i) / static_cast<float>(count_ - 1);
                samples_[static_cast<std::size_t>(i)].x += dx * t;
                samples_[static_cast<std::size_t>(i)].z += dz * t;
            }
        }
    }

    const Level& level_;
    bool closed_ = false;
    float length_ = 0;
    float sampleSpacing_ = 4.0f;
    int count_ = 0;
    std::vector<RoadPoint> samples_;
};

struct CarStats {
    float speed = 80;
    float acceleration = 14.5f;
    float handling = 1.95f;
    float nitro = 1;
};

struct Input {
    float steer = 0;
    float throttle = 1;
    float brake = 0;
    bool driftTap = false;
    bool nitroTap = false;
};

struct Car {
    Car() = default;

    explicit Car(const Track& track, const CarStats& carStats, float s, float lateral, bool player)
        : stats(carStats), isPlayer(player) {
        const auto p = track.At(s, lateral);
        x = p.x; y = p.y; z = p.z; heading = p.heading;
        float lat = 0;
        progress = track.Project(x, z, s, lat);
        previousS = progress;
        lap = s > track.Length() * 0.5f ? -1 : 0;
        progress += static_cast<float>(lap) * track.Length();
    }

    float Speed() const { return std::sqrt(vx * vx + vz * vz); }
    float TopSpeed() const {
        constexpr std::array<float, 4> boostMultipliers{{1, 1.2f, 1.33f, 1.5f}};
        return stats.speed * boostMultipliers[static_cast<std::size_t>(boostLevel)] *
               (superTime > 0 ? 1.25f : 1.0f) * rubber;
    }
    void TapNitro() {
        if (boostLevel == 0) {
            if (nitro >= 0.12f) { boostLevel = 1; beatTime = 0; }
            return;
        }
        const float phase = beatTime / 0.8f;
        if (phase >= 0.8f && phase <= 1.1f) {
            nitro = Clamp(nitro + 0.08f, 0, 1);
            boostLevel = std::min(boostLevel + 1, 3);
        }
        beatTime = 0;
    }

    void Update(const Track& track, const Input& input, float dt) {
        if (input.nitroTap) TapNitro();
        if (superTime > 0) superTime = std::max(0.0f, superTime - dt);
        if (boostLevel > 0) {
            beatTime += dt;
            if (beatTime > 0.88f) beatTime -= 0.8f;
            nitro -= (0.16f / stats.nitro) * (0.85f + 0.15f * boostLevel) * dt;
            if (nitro <= 0) { nitro = 0; boostLevel = 0; }
        }

        const float speed = Speed();
        float lateral = 0;
        const float s = track.Project(x, z, previousS, lateral);
        const auto road = track.At(s);
        const float forward = vx * std::sin(heading) + vz * std::cos(heading);
        const bool offRoad = std::abs(lateral) > track.RoadHalfWidth() + 1.3f;
        if (input.driftTap && !drifting && std::abs(input.steer) > 0.3f &&
            forward > 14 && !offRoad) {
            drifting = true;
            driftDirection = std::copysign(1.0f, input.steer);
            driftTime = 0;
        }
        if (drifting) {
            driftTime += dt;
            if ((std::abs(input.steer) < 0.12f ||
                 std::copysign(1.0f, input.steer) == -driftDirection) && driftTime > 0.3f) {
                drifting = false;
                if (driftTime >= 2.0f) nitro = Clamp(nitro + 0.1f, 0, 1);
                else if (driftTime >= 1.0f) nitro = Clamp(nitro + 0.05f, 0, 1);
            }
        }

        const float speedFactor = Clamp(speed / 12.0f, 0, 1) *
                                  (1.0f - 0.45f * Clamp(speed / 100.0f, 0, 1));
        const float yaw = drifting
            ? -(driftDirection * 0.55f + input.steer * 0.6f) * stats.handling * 1.25f * speedFactor
            : -input.steer * stats.handling * speedFactor;
        heading = WrapAngle(heading + yaw * dt);
        const float fx = std::sin(heading), fz = std::cos(heading);
        const float rx = -fz, rz = fx;
        float vf = vx * fx + vz * fz;
        float vr = vx * rx + vz * rz;
        const float top = TopSpeed() * (offRoad ? 0.72f : 1.0f);
        const float brake = drifting ? 0.0f : Clamp(input.brake, 0, 1);
        if (brake > 0.02f) {
            vf -= 38.0f * brake * dt;
        } else if (vf < top) {
            const bool boosting = boostLevel > 0 || superTime > 0;
            const float boostAcceleration =
                (boostLevel > 0 ? 1.6f + boostLevel * 0.4f : 1.0f) *
                (superTime > 0 ? 1.8f : 1.0f);
            vf += stats.acceleration * boostAcceleration *
                  std::max(Clamp(input.throttle, 0, 1), boosting ? 1.0f : 0.0f) *
                  (1.0f - (vf / top) * (vf / top) * 0.85f) * dt;
            if (!boosting && vf > 0)
                vf -= (1.0f - input.throttle) * (2.5f + vf * 0.03f) * dt;
            vf = std::min(vf, top);
        } else {
            vf += (top - vf) * 1.2f * dt;
        }
        vf = std::max(vf, -5.0f);
        const float grip = drifting ? 2.6f : (offRoad ? 6.0f : 11.0f);
        const float oldVr = vr;
        vr *= std::exp(-grip * dt);
        if (drifting) vf += std::abs(oldVr - vr) * 0.3f;
        vx = fx * vf + rx * vr;
        vz = fz * vf + rz * vr;
        x += vx * dt;
        z += vz * dt;
        const float nextS = track.Project(x, z, s, lateral);
        const auto nextRoad = track.At(nextS);
        y = nextRoad.y;
        if (previousS > track.Length() * 0.75f && nextS < track.Length() * 0.25f) ++lap;
        else if (previousS < track.Length() * 0.25f && nextS > track.Length() * 0.75f) --lap;
        previousS = nextS;
        progress = static_cast<float>(lap) * track.Length() + nextS;
        if (std::abs(lateral) > track.RoadHalfWidth() + 4.0f) {
            const float side = std::copysign(1.0f, lateral);
            const float correction = std::abs(lateral) - track.RoadHalfWidth() - 4.0f;
            x += road.tz * side * correction;
            z -= road.tx * side * correction;
            vx *= 0.88f;
            vz *= 0.88f;
            heading = Damp(heading, road.heading, 3.0f, dt);
        }
    }

    CarStats stats;
    bool isPlayer = false;
    float x = 0, y = 0, z = 0, heading = 0;
    float vx = 0, vz = 0, progress = 0, previousS = 0;
    float nitro = 0.35f, beatTime = 0, superTime = 0, rubber = 1;
    float driftTime = 0, driftDirection = 0;
    int boostLevel = 0, lap = 0;
    bool drifting = false, finished = false;
    float finishTime = 0;
};

class Race {
public:
    Race(const Level& level, const CarStats& playerStats, int carIndex)
        : level_(level), track_(level) {
        const float s = track_.StartS();
        player_ = Car(track_, playerStats, s - 22.0f, 0, true);
        const std::array<CarStats, 3> rivalStats{{
            {72.0f + level.difficulty * 8.5f, 13.0f + level.difficulty * 2.5f, 1.95f, 1.0f},
            {75.0f + level.difficulty * 8.5f, 14.0f + level.difficulty * 2.5f, 2.0f, 1.1f},
            {80, 14.5f, 1.95f, 1},
        }};
        const auto& stats = rivalStats[static_cast<std::size_t>((carIndex + 1) % 3)];
        rivals_[0] = Car(track_, stats, s - 8.0f, -3.4f, false);
        rivals_[1] = Car(track_, rivalStats[static_cast<std::size_t>((carIndex + 2) % 3)],
                         s - 11.0f, 3.4f, false);
    }

    void Update(float frameTime, const Input& input) {
        accumulator_ += std::min(frameTime, 0.1f);
        Input frameInput = input;
        bool firstStep = true;
        while (accumulator_ >= Step) {
            accumulator_ -= Step;
            if (countdown_ > 0) {
                countdown_ -= Step;
                if (countdown_ <= 0) started_ = true;
            } else {
                time_ += Step;
                UpdatePlayer(frameInput, firstStep);
                for (std::size_t i = 0; i < rivals_.size(); ++i)
                    UpdateRival(rivals_[i], i, Step);
                firstStep = false;
                if (!player_.finished && player_.progress >= TargetDistance()) {
                    player_.finished = true;
                    player_.finishTime = time_;
                    finished_ = true;
                }
            }
            frameInput.driftTap = false;
            frameInput.nitroTap = false;
        }
    }

    const Track& Road() const { return track_; }
    const Car& Player() const { return player_; }
    Car& Player() { return player_; }
    const std::array<Car, 2>& Rivals() const { return rivals_; }
    float Time() const { return time_; }
    float Countdown() const { return countdown_; }
    bool Started() const { return started_; }
    bool Finished() const { return finished_; }
    int Lap() const { return std::max(1, player_.lap + 1); }
    int LapCount() const { return level_.laps; }
    float TargetDistance() const {
        return level_.circuit ? static_cast<float>(level_.laps) * track_.Length()
                              : track_.FinishS();
    }

private:
    void UpdatePlayer(const Input& input, bool firstStep) {
        Input playerInput = input;
        if (!firstStep) {
            playerInput.driftTap = false;
            playerInput.nitroTap = false;
        }
        player_.Update(track_, playerInput, Step);
    }

    void UpdateRival(Car& car, std::size_t index, float dt) {
        if (car.finished) return;
        float lateral = 0;
        const float s = track_.Project(car.x, car.z, car.previousS, lateral);
        const float look = 7.0f + car.Speed() * 0.4f;
        const auto target = track_.At(s + look, index == 0 ? -2.0f : 2.0f);
        const float desired = std::atan2(target.x - car.x, target.z - car.z);
        const float steer = Clamp(-WrapAngle(desired - car.heading) * 2.6f, -1, 1);
        float corner = 0;
        for (float d = 10; d < 50; d += 8)
            corner = std::max(corner, std::abs(track_.CurvatureAt(s + d)));
        const float cornerSpeed = std::sqrt((28.0f + level_.difficulty * 20.0f) /
                                            std::max(corner, 1e-4f));
        Input input;
        input.steer = steer;
        input.brake = car.Speed() > cornerSpeed + 4.0f ? 0.5f : 0;
        input.throttle = 1;
        if (corner < 0.004f && car.nitro > 0.45f && car.boostLevel == 0 && car.Speed() > 25)
            input.nitroTap = std::fmod(time_ + static_cast<float>(index), 4.5f) < dt;
        car.Update(track_, input, dt);
        if (car.progress >= TargetDistance()) {
            car.finished = true;
            car.finishTime = time_;
        }
    }

    const Level& level_;
    Track track_;
    Car player_;
    std::array<Car, 2> rivals_{};
    float time_ = 0;
    float countdown_ = 3.6f;
    float accumulator_ = 0;
    bool started_ = false;
    bool finished_ = false;
};

inline CarStats StatsForCar(int index) {
    switch (index % 3) {
        case 1: return {82, 15.5f, 2.1f, 1.1f};
        case 2: return {86, 16.5f, 2.05f, 1.25f};
        default: return {80, 14.5f, 1.95f, 1.0f};
    }
}

} // namespace solrush
