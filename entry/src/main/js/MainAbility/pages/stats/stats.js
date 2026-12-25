import router from '@system.router';
import { formatDuration, loadLastJump, setLastJump, createDemoJump } from '../../common/jumpStore.js';

export default {
  data: {
    jumpJson: '',
    demoMode: false,
    pageTitle: 'RESUME DU SAUT',
    hasData: false,
    isDemo: false,
    totalTimeText: '0S',
    freefallTimeText: '0S',
    canopyTimeText: '0S',
    maxVSpeedText: '0 KM/H',
    maxHSpeedText: '0 KM/H',
    maxGForceText: '1.0 G',
    exitAltText: '0 M',
    openingAltText: '0 M',
    maxAltText: '0 M',
    maxHrText: '-- BPM',
    avgHrText: '-- BPM',
    distText: '0 M'
  },

  onInit() {
    var self = this;
    if (this.jumpJson) {
      try {
        var passed = JSON.parse(this.jumpJson);
        setLastJump(passed);
        this._applyJump(passed);
        return;
      } catch (e) {}
    }
    if (this.demoMode) {
      var demo = createDemoJump();
      setLastJump(demo);
      this._applyJump(demo);
      return;
    }
    loadLastJump(function (jump) {
      self._applyJump(jump);
    });
  },

  _applyJump(jump) {
    if (!jump) {
      this.hasData = false;
      return;
    }
    this._currentJump = jump;
    this.hasData = true;
    this.isDemo = !!jump.isDemo;
    this.totalTimeText = formatDuration(jump.totalTime);
    this.freefallTimeText = formatDuration(jump.freefallTime);
    this.canopyTimeText = formatDuration(jump.canopyTime);
    this.maxVSpeedText = (jump.maxVerticalSpeedKmh || 0) + ' KM/H';
    this.maxHSpeedText = (jump.maxHorizontalSpeedKmh || 0) + ' KM/H';
    this.maxGForceText = (jump.maxGForce || 1.0) + ' G';
    this.exitAltText = (jump.exitAltitude || 0) + ' M';
    this.openingAltText = (jump.openingAltitude || 0) + ' M';
    this.maxAltText = (jump.maxAltitude || 0) + ' M';
    this.maxHrText = jump.maxHeartRate > 0 ? jump.maxHeartRate + ' BPM' : '-- BPM';
    this.avgHrText = jump.avgHeartRate > 0 ? jump.avgHeartRate + ' BPM' : '-- BPM';
    this.distText = (jump.horizontalDistanceM || 0) + ' M';
  },

  openGps() {
    var payload = this._currentJump ? JSON.stringify(this._currentJump) : this.jumpJson;
    router.replace({
      uri: 'pages/gps/gps',
      params: { jumpJson: payload || '', demoMode: this.isDemo }
    });
  },

  goBack() {
    router.replace({ uri: 'pages/index/index' });
  }
};
