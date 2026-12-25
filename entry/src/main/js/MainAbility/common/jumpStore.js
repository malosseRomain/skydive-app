import storage from '@system.storage';

var STORAGE_KEY_LAST_JUMP = 'last_jump_v1';
var STORAGE_KEY_GROUND_PRESSURE = 'ground_pressure_v1';

var state = {
  groundPressure: 1013.25,
  lastJump: null
};

export function downsamplePoints(points, maxCount) {
  if (!points || maxCount <= 0) {
    return [];
  }
  if (points.length <= maxCount) {
    return points;
  }
  if (maxCount === 1) {
    return [points[0]];
  }
  var out = [];
  var step = (points.length - 1) / (maxCount - 1);
  var i;
  for (i = 0; i < maxCount; i++) {
    out.push(points[Math.round(i * step)]);
  }
  return out;
}

export function normalizePressureHpa(rawPressure) {
  var p = Number(rawPressure);
  if (!p || p <= 0) {
    return 1013.25;
  }
  // Certains capteurs/simulateurs retournent la pression en Pascals (ex: 101325 Pa)
  if (p > 2000) {
    return p / 100;
  }
  return p;
}

export function pressureToAltitudeMeters(pressureHpa, refPressureHpa) {
  var p = normalizePressureHpa(pressureHpa);
  var p0 = Number(refPressureHpa) > 0 ? normalizePressureHpa(refPressureHpa) : 1013.25;
  if (!p || p <= 0) {
    return 0;
  }
  return Math.round(44330 * (1 - Math.pow(p / p0, 0.1903)));
}

export function haversineMeters(lat1, lon1, lat2, lon2) {
  var toRad = Math.PI / 180;
  var dLat = (lat2 - lat1) * toRad;
  var dLon = (lon2 - lon1) * toRad;
  var a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  var c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return 6371000 * c;
}

export function degToCardinal(deg) {
  var dirs = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
  var norm = ((deg % 360) + 360) % 360;
  var idx = Math.round(norm / 45) % 8;
  return Math.round(norm) + '° ' + dirs[idx];
}

export function formatDuration(totalSec) {
  var sec = Math.max(0, Math.round(totalSec || 0));
  var m = Math.floor(sec / 60);
  var s = sec % 60;
  if (m > 0) {
    return m + 'M ' + (s < 10 ? '0' : '') + s + 'S';
  }
  return s + 'S';
}

export function formatClock(totalSec) {
  var sec = Math.max(0, Math.round(totalSec || 0));
  var m = Math.floor(sec / 60);
  var s = sec % 60;
  return m + ':' + (s < 10 ? '0' : '') + s;
}

export function getGroundPressure() {
  return state.groundPressure;
}

export function setGroundPressure(pressureHpa) {
  if (pressureHpa > 300 && pressureHpa < 1100) {
    state.groundPressure = pressureHpa;
    try {
      storage.set({
        key: STORAGE_KEY_GROUND_PRESSURE,
        value: String(pressureHpa)
      });
    } catch (e) {
      console.error('Storage groundPressure error');
    }
  }
}

export function loadGroundPressure(callback) {
  try {
    storage.get({
      key: STORAGE_KEY_GROUND_PRESSURE,
      default: '1013.25',
      success: function (data) {
        var val = parseFloat(data);
        if (val > 300 && val < 1100) {
          state.groundPressure = val;
        }
        if (callback) {
          callback(state.groundPressure);
        }
      },
      fail: function () {
        if (callback) {
          callback(state.groundPressure);
        }
      }
    });
  } catch (e) {
    if (callback) {
      callback(state.groundPressure);
    }
  }
}

export function setLastJump(jumpData) {
  state.lastJump = jumpData;
  try {
    storage.set({
      key: STORAGE_KEY_LAST_JUMP,
      value: JSON.stringify(jumpData)
    });
  } catch (e) {
    console.error('Storage setLastJump error');
  }
}

export function getLastJump() {
  return state.lastJump;
}

export function loadLastJump(callback) {
  if (state.lastJump) {
    callback(state.lastJump);
    return;
  }
  try {
    storage.get({
      key: STORAGE_KEY_LAST_JUMP,
      default: '',
      success: function (data) {
        if (data) {
          try {
            state.lastJump = JSON.parse(data);
          } catch (err) {
            state.lastJump = null;
          }
        }
        callback(state.lastJump);
      },
      fail: function () {
        callback(null);
      }
    });
  } catch (e) {
    callback(null);
  }
}

export function createDemoJump() {
  var baseLat = 45.1885;
  var baseLon = 5.7245;
  var coords = [];
  var i;

  // Montee avion (8 points)
  for (i = 0; i < 8; i++) {
    coords.push({
      latitude: baseLat + i * 0.0012,
      longitude: baseLon - 0.012 + i * 0.0011,
      altitude: 400 + i * 500,
      phase: 'MONTEE'
    });
  }
  // Chute libre (6 points)
  for (i = 0; i < 6; i++) {
    coords.push({
      latitude: baseLat + 0.0084 + i * 0.00035,
      longitude: baseLon - 0.0032 + i * 0.0004,
      altitude: 3900 - i * 550,
      phase: 'CHUTE'
    });
  }
  // Sous voile (10 points - circuit d'atterrissage)
  var canopyOffsets = [
    [0.0102, -0.0010, 1050],
    [0.0110, 0.0004, 920],
    [0.0115, 0.0018, 790],
    [0.0108, 0.0029, 650],
    [0.0094, 0.0031, 520],
    [0.0079, 0.0025, 390],
    [0.0068, 0.0016, 260],
    [0.0059, 0.0009, 150],
    [0.0052, 0.0004, 60],
    [0.0048, 0.0001, 0]
  ];
  for (i = 0; i < canopyOffsets.length; i++) {
    coords.push({
      latitude: baseLat + canopyOffsets[i][0],
      longitude: baseLon + canopyOffsets[i][1],
      altitude: canopyOffsets[i][2],
      phase: 'VOILE'
    });
  }

  return {
    isDemo: true,
    timestamp: Date.now(),
    totalTime: 960,
    freefallTime: 52,
    canopyTime: 165,
    maxVerticalSpeedKmh: 224,
    maxHorizontalSpeedKmh: 46,
    maxGForce: 2.3,
    maxAltitude: 4020,
    exitAltitude: 3980,
    openingAltitude: 1050,
    maxHeartRate: 174,
    avgHeartRate: 142,
    horizontalDistanceM: 2150,
    pathCoordinates: coords
  };
}
