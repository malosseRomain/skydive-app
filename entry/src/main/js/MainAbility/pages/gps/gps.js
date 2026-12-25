import router from '@system.router';
import { loadLastJump, setLastJump, createDemoJump } from '../../common/jumpStore.js';

var PHASE_COLORS = {
  PRET: '#6E8299',
  MONTEE: '#6E8299',
  CHUTE: '#FF7700',
  VOILE: '#00FFFF'
};

export default {
  data: {
    jumpJson: '',
    demoMode: false,
    hasTrack: false,
    noGpsReason: 'Effectuez un saut en exterieur pour capter les satellites.',
    metaText: '0 pts GPS'
  },

  onInit() {
    this._jump = null;
  },

  onReady() {
    var self = this;
    if (this.jumpJson) {
      try {
        var passed = JSON.parse(this.jumpJson);
        setLastJump(passed);
        this._renderJump(passed);
        return;
      } catch (e) {}
    }
    if (this.demoMode) {
      var demo = createDemoJump();
      setLastJump(demo);
      this._renderJump(demo);
      return;
    }
    loadLastJump(function (jump) {
      self._renderJump(jump);
    });
  },

  _renderJump(jump) {
    var self = this;
    this._jump = jump;
    if (!jump || !jump.pathCoordinates || jump.pathCoordinates.length < 2) {
      this.hasTrack = false;
      var count = jump && jump.pathCoordinates ? jump.pathCoordinates.length : 0;
      this.metaText = count + ' pt GPS';
      return;
    }

    this.hasTrack = true;
    this.metaText =
      jump.pathCoordinates.length + ' pts | ' +
      (jump.horizontalDistanceM || 0) + ' M | Alt ' +
      (jump.maxAltitude || 0) + ' M';

    setTimeout(function () {
      self._drawTrack(jump.pathCoordinates);
    }, 60);
  },

  _drawTrack(coords) {
    var canvas = this.$refs.gpsCanvas;
    if (!canvas) {
      return;
    }
    var ctx = canvas.getContext('2d');
    if (!ctx) {
      return;
    }

    var W = 380;
    var H = 224;
    var pad = 24;

    ctx.fillStyle = '#0B1016';
    ctx.fillRect(0, 0, W, H);

    // Grille legere
    ctx.strokeStyle = '#18222E';
    ctx.lineWidth = 1;
    var g;
    for (g = 1; g < 4; g++) {
      var gx = Math.round((W / 4) * g);
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, H);
      ctx.stroke();

      var gy = Math.round((H / 4) * g);
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.lineTo(W, gy);
      ctx.stroke();
    }

    // Calcul des bornes avec correction latitude
    var minLat = coords[0].latitude;
    var maxLat = coords[0].latitude;
    var minLon = coords[0].longitude;
    var maxLon = coords[0].longitude;
    var i;
    for (i = 1; i < coords.length; i++) {
      if (coords[i].latitude < minLat) minLat = coords[i].latitude;
      if (coords[i].latitude > maxLat) maxLat = coords[i].latitude;
      if (coords[i].longitude < minLon) minLon = coords[i].longitude;
      if (coords[i].longitude > maxLon) maxLon = coords[i].longitude;
    }

    var midLatRad = ((minLat + maxLat) / 2) * (Math.PI / 180);
    var cosLat = Math.max(0.2, Math.cos(midLatRad));
    var spanLon = Math.max(0.0002, (maxLon - minLon) * cosLat);
    var spanLat = Math.max(0.0002, maxLat - minLat);

    var drawW = W - pad * 2;
    var drawH = H - pad * 2;
    var scale = Math.min(drawW / spanLon, drawH / spanLat);
    var offsetX = pad + (drawW - spanLon * scale) / 2;
    var offsetY = pad + (drawH - spanLat * scale) / 2;

    var project = function (pt) {
      var px = offsetX + ((pt.longitude - minLon) * cosLat) * scale;
      var py = H - (offsetY + (pt.latitude - minLat) * scale);
      return { x: px, y: py };
    };

    // Segments colores par phase
    var exitIdx = -1;
    var openIdx = -1;
    ctx.lineWidth = 4;
    for (i = 1; i < coords.length; i++) {
      var p1 = project(coords[i - 1]);
      var p2 = project(coords[i]);
      var phase = coords[i].phase || 'VOILE';
      if (exitIdx === -1 && phase === 'CHUTE') {
        exitIdx = i;
      }
      if (openIdx === -1 && phase === 'VOILE') {
        openIdx = i;
      }
      ctx.strokeStyle = PHASE_COLORS[phase] || '#00FFFF';
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();
    }

    // Marqueurs cles
    var drawDot = function (pt, color, radius) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, radius, 0, Math.PI * 2);
      ctx.fill();
    };

    drawDot(project(coords[0]), '#FFFFFF', 5);
    if (exitIdx !== -1) {
      drawDot(project(coords[exitIdx]), '#FF7700', 6);
    }
    if (openIdx !== -1) {
      drawDot(project(coords[openIdx]), '#39FF14', 6);
    }
    drawDot(project(coords[coords.length - 1]), '#FF3366', 6);

    // Indicateur Nord
    try {
      ctx.fillStyle = '#FFD700';
      ctx.font = '18px sans-serif';
      ctx.fillText('N', W - 26, 24);
    } catch (e) {}
  },

  goStats() {
    var payload = this._jump ? JSON.stringify(this._jump) : this.jumpJson;
    router.replace({
      uri: 'pages/stats/stats',
      params: { jumpJson: payload || '', demoMode: this.demoMode }
    });
  },

  goHome() {
    router.replace({ uri: 'pages/index/index' });
  }
};
