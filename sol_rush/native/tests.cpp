#include "game.hpp"

#include <cassert>
#include <cmath>
#include <iostream>

int main() {
    using namespace solrush;

    for (const auto& level : Levels) {
        Track track(level);
        assert(track.Samples().size() > 100);
        assert(track.Length() > 1000);
        const auto point = track.At(track.Length() * 0.37f, 4.0f);
        assert(std::isfinite(point.x) && std::isfinite(point.y) && std::isfinite(point.z));
        float lateral = 0;
        const float projected = track.Project(point.x, point.z, track.Length() * 0.37f, lateral);
        assert(std::abs(projected - track.Length() * 0.37f) < 9.0f);
        assert(std::abs(lateral - 4.0f) < 1.0f);
    }

    Track track(Levels[0]);
    Car car(track, StatsForCar(0), track.StartS() - 22.0f, 0, true);
    Input throttle;
    for (int i = 0; i < 120; ++i) car.Update(track, throttle, Step);
    assert(car.Speed() > 10.0f);
    assert(std::isfinite(car.progress));

    Input nitro;
    nitro.nitroTap = true;
    car.Update(track, nitro, Step);
    assert(car.boostLevel == 1);
    assert(car.nitro < 0.35f);

    Race race(Levels[2], StatsForCar(0), 0);
    Input steering;
    for (int i = 0; i < 720; ++i) race.Update(1.0f / 60.0f, steering);
    assert(race.Started());
    assert(race.Time() > 7.0f);
    assert(std::isfinite(race.Player().x));

    std::cout << "Native racing engine checks passed for all 12 tracks.\n";
}
