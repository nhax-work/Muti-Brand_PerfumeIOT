#include "../../arduino/ScentStationValveDevice/PumpTiming.h"
using PumpTiming::resolve;
static_assert(resolve(0, true, 0, 0, true) == 100 && resolve(0, false, 0, 0, true) == 100,
              "NULL or absent web timing inherits the board default");
static_assert(resolve(0, true, 1001, 0, true) == 0,
              "Inherited duration still validates valve delays");
static_assert(resolve(2000, false, 0, 0) == 100, "Legacy backend never restores the old 2-second duration");
static_assert(resolve(100, true, 0, 0) == 100 && resolve(250, true, 0, 0) == 250 &&
              resolve(1000, true, 0, 0) == 1000, "New config applies independently to each slot");
static_assert(resolve(1, true, 0, 0) == 1 && resolve(3499, true, 0, 0) == 3499, "Valid boundaries");
static_assert(resolve(0, true, 0, 0) == 0 && resolve(3500, true, 0, 0) == 0 &&
              resolve(0xffffffff, true, 0, 0) == 0, "Invalid timing fails closed");
static_assert(resolve(1499, true, 1000, 1000) == 1499 && resolve(1500, true, 1000, 1000) == 0,
              "Lead, pump and tail must remain strictly below the hardware cutoff");
static_assert(resolve(100, true, 1001, 0) == 0, "Invalid valve delays are rejected");
