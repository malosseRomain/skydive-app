import router from '@system.router';
import sensor from '@system.sensor';
import geolocation from '@system.geolocation';
import vibrator from '@system.vibrator';
import brightness from '@system.brightness';
import {
  downsamplePoints,
  normalizePressureHpa,
  pressureToAltitudeMeters,
  haversineMeters,
  degToCardinal,
  formatClock,
  getGroundPressure,
  setGroundPressure,
  loadGroundPressure,
  setLastJump,
  createDemoJump
} from '../../common/jumpStore.js';

var PHASE_STYLES = {
  PRET: { label: 'PRET', bg: '#1E2A38', color: '#8EA0B5' },
  MONTEE: { label: 'MONTEE', bg: '#1A3A5C', color: '#4DA6FF' },
  CHUTE: { label: 'CHUTE', bg: '#4D1A00', color: '#FF7700' },
  VOILE: { label: 'VOILE', bg: '#003D33', color: '#00FFFF' }
};

export default {
  data: {
    altitude: 0,
    vSpeedKmh: 0,
    hSpeedKmh: 0,
    gForce: '1.0',
    heading: '---',
    heartRateText: '-- BPM',
    pressure: '1013.3',
    currentTime: '--:--',
    displayChrono: '0:00',
    gpsStatus: 'GPS...',
    phaseLabel: 'PRET',
    phaseBg: '#1E2A38',
    phaseColor: '#8EA0B5',
    isJumping: false,
    stopBtnLabel: 'FIN DU SAUT'
  },

  onInit() {
    var self = this;
    this._timer = -1;
    this._canStop = false;
    this._stopUnlockTimer = -1;
    this._lastPressure = 1013.25;
    this._hasAutoCalibrated = false;
    this._lastAlt = 0;
    this._lastBaroTime = 0;
    this._smoothVSpeedMs = 0;
    this._phase = 'PRET';
    this._canopyConfirmCount = 0;
    this._alertsTriggered = {};
    this._lastGpsPoint = null;
    this._lastSavedGpsTime = 0;
    this._resetJumpMetrics();

    loadGroundPressure(function () {
      self._updateClock();
    });
  },

  onShow() {
    this._updateClock();
    this._startClockLoop();
    this._startSensors();
    this._startGps();
  },

  onHide() {
    this._cleanupAll();
  },

  onDestroy() {
    this._cleanupAll();
  },

  _resetJumpMetrics() {
    this._totalSeconds = 0;
    this._freefallSeconds = 0;
    this._canopySeconds = 0;
    this._maxVSpeedKmh = 0;
    this._maxHSpeedKmh = 0;
    this._maxGForce = 1.0;
    this._maxAltitude = 0;
    this._exitAltitude = 0;
    this._openingAltitude = 0;
    this._maxHeartRate = 0;
    this._hrSum = 0;
    this._hrCount = 0;
    this._horizontalDistanceM = 0;
    this._climbCoords = [];
    this._freefallCoords = [];
    this._canopyCoords = [];
    this._lastGpsPoint = null;
    this._lastSavedGpsTime = 0;
    this._canopyConfirmCount = 0;
    this._alertsTriggered = {};
  },

  _applyPhase(phaseKey) {
    if (this._phase === phaseKey) {
      return;
    }
    this._phase = phaseKey;
    var style = PHASE_STYLES[phaseKey] || PHASE_STYLES.PRET;
    this.phaseLabel = style.label;
    this.phaseBg = style.bg;
    this.phaseColor = style.color;

    if (phaseKey === 'CHUTE' || phaseKey === 'VOILE') {
      this._vibrate('short');
    }
  },

  _vibrate(mode) {
    try {
      vibrator.vibrate({
        mode: mode || 'short',
        success: function () {},
        fail: function () {}
      });
    } catch (e) {
      console.error('Vibrator unavailable');
    }
  },

  _setKeepScreenOn(enabled) {
    try {
      brightness.setKeepScreenOn({
        keepScreenOn: !!enabled,
        success: function () {},
        fail: function () {}
      });
    } catch (e) {
      console.error('Brightness unavailable');
    }
  },

  _updateClock() {
    var now = new Date();
    var hh = now.getHours();
    var mm = now.getMinutes();
    this.currentTime = (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm;
  },

  _startClockLoop() {
    var self = this;
    if (this._timer !== -1) {
      clearInterval(this._timer);
    }
    this._timer = setInterval(function () {
      self._updateClock();
      if (self.isJumping) {
        self._totalSeconds += 1;
        if (self._phase === 'CHUTE') {
          self._freefallSeconds += 1;
        } else if (self._phase === 'VOILE') {
          self._canopySeconds += 1;
        }
        self.displayChrono = formatClock(self._totalSeconds);
      }
    }, 1000);
  },

  _startSensors() {
    var self = this;

    // 1. Barometre -> Altitude AGL & vitesse verticale & detection de phase
    try {
      sensor.subscribeBarometer({
        success: function (data) {
          if (!data || typeof data.pressure !== 'number') {
            return;
          }
          var pHpa = normalizePressureHpa(data.pressure);
          self._lastPressure = pHpa;
          self.pressure = (Math.round(pHpa * 10) / 10).toFixed(1);

          if (!self._hasAutoCalibrated && !self.isJumping) {
            self._hasAutoCalibrated = true;
            if (Math.abs(pressureToAltitudeMeters(pHpa, getGroundPressure())) > 5000) {
              setGroundPressure(pHpa);
            }
          }

          var alt = pressureToAltitudeMeters(pHpa, getGroundPressure());
          self.altitude = alt;

          var nowMs = Date.now();
          if (self._lastBaroTime > 0) {
            var dt = (nowMs - self._lastBaroTime) / 1000;
            if (dt >= 0.25 && dt < 10) {
              var rawVz = (alt - self._lastAlt) / dt;
              self._smoothVSpeedMs = self._smoothVSpeedMs * 0.65 + rawVz * 0.35;
              var vKmh = Math.round(Math.abs(self._smoothVSpeedMs) * 3.6);
              self.vSpeedKmh = vKmh;

              if (self.isJumping) {
                self._processSkydivingPhase(alt, self._smoothVSpeedMs, vKmh);
              }
            }
          }
          self._lastAlt = alt;
          self._lastBaroTime = nowMs;
        },
        fail: function (data, code) {
          console.error('Barometer fail: ' + code);
        }
      });
    } catch (e) {
      console.error('Barometer error');
    }

    // 2. Accelerometre -> Force G
    try {
      sensor.subscribeAccelerometer({
        interval: 'ui',
        success: function (data) {
          if (!data) {
            return;
          }
          var mag = Math.sqrt(data.x * data.x + data.y * data.y + data.z * data.z);
          var g = Math.round((mag / 9.80665) * 10) / 10;
          self.gForce = g.toFixed(1);
          if (self.isJumping && g > self._maxGForce) {
            self._maxGForce = g;
          }
        },
        fail: function (data, code) {
          console.error('Accelerometer fail: ' + code);
        }
      });
    } catch (e) {
      console.error('Accelerometer error');
    }

    // 3. Boussole -> Cap
    try {
      sensor.subscribeCompass({
        success: function (data) {
          if (data && typeof data.direction === 'number') {
            self.heading = degToCardinal(data.direction);
          }
        },
        fail: function (data, code) {
          console.error('Compass fail: ' + code);
        }
      });
    } catch (e) {
      console.error('Compass error');
    }

    // 4. Frequence cardiaque (255 = valeur invalide sur liteWearable)
    try {
      sensor.subscribeHeartRate({
        success: function (data) {
          if (!data || typeof data.heartRate !== 'number') {
            return;
          }
          if (data.heartRate <= 0 || data.heartRate === 255) {
            return;
          }
          var hr = Math.round(data.heartRate);
          self.heartRateText = hr + ' BPM';
          if (self.isJumping) {
            if (hr > self._maxHeartRate) {
              self._maxHeartRate = hr;
            }
            self._hrSum += hr;
            self._hrCount += 1;
          }
        },
        fail: function (data, code) {
          console.error('HeartRate fail: ' + code);
        }
      });
    } catch (e) {
      console.error('HeartRate error');
    }
  },

  _processSkydivingPhase(alt, vzMs, vKmh) {
    if (alt > this._maxAltitude) {
      this._maxAltitude = alt;
    }
    if (vKmh > this._maxVSpeedKmh) {
      this._maxVSpeedKmh = vKmh;
    }

    // Machine a etats : MONTEE -> CHUTE -> VOILE
    if (this._phase === 'MONTEE') {
      // Chute libre detectee quand descente > 18 m/s (~65 km/h)
      if (vzMs < -18) {
        this._exitAltitude = Math.max(alt, this._maxAltitude);
        this._applyPhase('CHUTE');
      }
    } else if (this._phase === 'CHUTE') {
      // Ouverture voile detectee quand la vitesse verticale ralentit sous 10 m/s
      if (vzMs > -10) {
        this._canopyConfirmCount += 1;
        if (this._canopyConfirmCount >= 3) {
          this._openingAltitude = alt;
          this._applyPhase('VOILE');
        }
      } else {
        this._canopyConfirmCount = 0;
      }
    }

    // Alertes vibrantes aux paliers d'altitude en descente
    if (vzMs < -3 && (this._phase === 'CHUTE' || this._phase === 'VOILE')) {
      var thresholds = [1500, 1000, 300];
      var i;
      for (i = 0; i < thresholds.length; i++) {
        var t = thresholds[i];
        if (!this._alertsTriggered[t] && alt <= t && alt > t - 200 && this._maxAltitude > t + 300) {
          this._alertsTriggered[t] = true;
          this._vibrate('long');
          break;
        }
      }
    }
  },

  _startGps() {
    var self = this;
    try {
      geolocation.subscribe({
        coordType: 'wgs84',
        success: function (loc) {
          if (!loc || typeof loc.latitude !== 'number' || typeof loc.longitude !== 'number') {
            return;
          }
          self.gpsStatus = 'GPS OK';

          if (!self.isJumping) {
            return;
          }

          var nowTime = loc.time || Date.now();
          if (self._lastGpsPoint) {
            var dtSec = (nowTime - self._lastGpsPoint.time) / 1000;
            if (dtSec >= 0.5) {
              var distM = haversineMeters(
                self._lastGpsPoint.latitude,
                self._lastGpsPoint.longitude,
                loc.latitude,
                loc.longitude
              );
              // Filtre simple anti-saut GPS aberrant
              if (!loc.accuracy || loc.accuracy <= 60) {
                self._horizontalDistanceM += distM;
                var hKmh = Math.round((distM / dtSec) * 3.6);
                if (hKmh <= 350) {
                  self.hSpeedKmh = hKmh;
                  if (hKmh > self._maxHSpeedKmh) {
                    self._maxHSpeedKmh = hKmh;
                  }
                }
              }
            }
          }

          var pt = {
            latitude: Math.round(loc.latitude * 1000000) / 1000000,
            longitude: Math.round(loc.longitude * 1000000) / 1000000,
            altitude: self.altitude,
            time: nowTime,
            phase: self._phase
          };
          self._lastGpsPoint = pt;

          // Priorite 1 : 100% des points en CHUTE LIBRE (aucun filtrage temporel)
          if (self._phase === 'CHUTE') {
            if (self._freefallCoords.length < 350) {
              self._freefallCoords.push(pt);
              self._lastSavedGpsTime = nowTime;
            }
            return;
          }

          // Priorite 2 : SOUS VOILE (1 pt / seconde)
          if (self._phase === 'VOILE') {
            if (self._lastSavedGpsTime === 0 || (nowTime - self._lastSavedGpsTime) >= 1000) {
              self._canopyCoords.push(pt);
              self._lastSavedGpsTime = nowTime;
              if (self._canopyCoords.length > 320) {
                self._canopyCoords = downsamplePoints(self._canopyCoords, 240);
              }
            }
            return;
          }

          // Priorite 3 : MONTEE avion (1 pt / 10 secondes, plafonne en memoire)
          if (self._lastSavedGpsTime === 0 || (nowTime - self._lastSavedGpsTime) >= 10000) {
            self._climbCoords.push(pt);
            self._lastSavedGpsTime = nowTime;
            if (self._climbCoords.length > 140) {
              self._climbCoords = downsamplePoints(self._climbCoords, 100);
            }
          }
        },
        fail: function () {
          self.gpsStatus = 'GPS ?';
        }
      });
    } catch (e) {
      self.gpsStatus = 'GPS OFF';
    }
  },

  _cleanupAll() {
    if (this._timer !== -1) {
      clearInterval(this._timer);
      this._timer = -1;
    }
    if (this._stopUnlockTimer !== -1) {
      clearTimeout(this._stopUnlockTimer);
      this._stopUnlockTimer = -1;
    }
    this._setKeepScreenOn(false);
    try { sensor.unsubscribeBarometer(); } catch (e) {}
    try { sensor.unsubscribeAccelerometer(); } catch (e) {}
    try { sensor.unsubscribeCompass(); } catch (e) {}
    try { sensor.unsubscribeHeartRate(); } catch (e) {}
    try { geolocation.unsubscribe(); } catch (e) {}
  },

  calibrateGround() {
    if (this._lastPressure > 300 && this._lastPressure < 1100) {
      setGroundPressure(this._lastPressure);
      this.altitude = 0;
      this._vibrate('short');
    }
  },

  startJump() {
    var self = this;
    this._resetJumpMetrics();
    this.displayChrono = '0:00';
    this.isJumping = true;
    this._canStop = false;
    this.stopBtnLabel = 'VERROU 2S...';
    this._applyPhase('MONTEE');
    this._setKeepScreenOn(true);
    this._vibrate('short');

    if (this._stopUnlockTimer !== -1) {
      clearTimeout(this._stopUnlockTimer);
    }
    this._stopUnlockTimer = setTimeout(function () {
      self._canStop = true;
      self.stopBtnLabel = 'FIN DU SAUT';
    }, 2000);
  },

  stopJump() {
    if (!this.isJumping || !this._canStop) {
      return;
    }
    this.isJumping = false;
    this._setKeepScreenOn(false);
    this._vibrate('short');

    var MAX_TOTAL_POINTS = 400;
    var keptFreefall = this._freefallCoords.slice(0, MAX_TOTAL_POINTS);
    var canopyBudget = Math.max(0, MAX_TOTAL_POINTS - keptFreefall.length);
    var keptCanopy = downsamplePoints(this._canopyCoords, canopyBudget);
    var climbBudget = Math.max(0, MAX_TOTAL_POINTS - keptFreefall.length - keptCanopy.length);
    var keptClimb = downsamplePoints(this._climbCoords, climbBudget);
    var finalPath = keptClimb.concat(keptFreefall, keptCanopy);

    var avgHr = this._hrCount > 0 ? Math.round(this._hrSum / this._hrCount) : 0;
    var summary = {
      isDemo: false,
      timestamp: Date.now(),
      totalTime: this._totalSeconds,
      freefallTime: this._freefallSeconds,
      canopyTime: this._canopySeconds,
      maxVerticalSpeedKmh: this._maxVSpeedKmh,
      maxHorizontalSpeedKmh: this._maxHSpeedKmh,
      maxGForce: Math.round(this._maxGForce * 10) / 10,
      maxAltitude: this._maxAltitude,
      exitAltitude: this._exitAltitude,
      openingAltitude: this._openingAltitude,
      maxHeartRate: this._maxHeartRate,
      avgHeartRate: avgHr,
      horizontalDistanceM: Math.round(this._horizontalDistanceM),
      pathCoordinates: finalPath
    };

    setLastJump(summary);
    this._applyPhase('PRET');
    router.replace({
      uri: 'pages/stats/stats',
      params: { jumpJson: JSON.stringify(summary) }
    });
  },

  openLastStats() {
    router.replace({ uri: 'pages/stats/stats' });
  },

  runDemoJump() {
    var demo = createDemoJump();
    setLastJump(demo);
    router.replace({
      uri: 'pages/stats/stats',
      params: { jumpJson: JSON.stringify(demo), demoMode: true }
    });
  }
};
