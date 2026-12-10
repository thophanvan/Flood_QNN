(function () {
  'use strict';

  const DATA = window.GHENH_RANG_FLOOD_DATA;
  if (!DATA) {
    console.error('Không tìm thấy dữ liệu GHENH_RANG_FLOOD_DATA');
    return;
  }

  // Application State
  const state = {
    stepIndex: 5, // Mặc định tại đỉnh lũ 19/11 02:00
    isPlaying: false,
    playTimer: null,
    speedMs: 1400,
    speedLabel: '1x',
    searchQuery: '',
    severityFilter: 'all',
    selectedZoneId: 'fz-clv',
    activeBasemap: 'dark'
  };

  // DOM References
  const el = {
    headerTimestamp: document.getElementById('headerTimestamp'),
    alertLevelChip: document.getElementById('alertLevelChip'),
    kpiMaxDepth: document.getElementById('kpiMaxDepth'),
    kpiMaxLoc: document.getElementById('kpiMaxLoc'),
    kpiRainfall: document.getElementById('kpiRainfall'),
    kpiRainRate: document.getElementById('kpiRainRate'),
    kpiArea: document.getElementById('kpiArea'),
    kpiHouseholds: document.getElementById('kpiHouseholds'),
    kpiEvacuated: document.getElementById('kpiEvacuated'),
    zoneSearchInput: document.getElementById('zoneSearchInput'),
    severityFilters: document.getElementById('severityFilters'),
    zoneCardsList: document.getElementById('zoneCardsList'),
    zoneCountBadge: document.getElementById('zoneCountBadge'),
    timelineSlider: document.getElementById('timelineSlider'),
    timelineTicks: document.getElementById('timelineTicks'),
    timelinePhaseText: document.getElementById('timelinePhaseText'),
    timelineStepCounter: document.getElementById('timelineStepCounter'),
    btnPlayPause: document.getElementById('btnPlayPause'),
    iconPlay: document.getElementById('iconPlay'),
    iconPause: document.getElementById('iconPause'),
    btnPrevStep: document.getElementById('btnPrevStep'),
    btnNextStep: document.getElementById('btnNextStep'),
    btnSpeed: document.getElementById('btnSpeed'),
    btnResetView: document.getElementById('btnResetView'),
    btnFitBoundary: document.getElementById('btnFitBoundary'),
    btnExportCsv: document.getElementById('btnExportCsv'),
    btnToggleLegend: document.getElementById('btnToggleLegend'),
    legendBody: document.getElementById('legendBody'),
    btnToggleDrawer: document.getElementById('btnToggleDrawer'),
    sidebarRight: document.getElementById('sidebarRight'),
    hydrographSvg: document.getElementById('hydrographSvg'),
    hydrographTooltip: document.getElementById('hydrographTooltip'),
    districtBars: document.getElementById('districtBars'),
    selectedDetailBody: document.getElementById('selectedDetailBody')
  };

  // Initialize Map
  const map = L.map('map', {
    center: DATA.center,
    zoom: DATA.zoom,
    zoomControl: true
  });

  // Basemaps
  const basemaps = {
    dark: L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
      attribution: '&copy; OpenStreetMap &copy; CARTO',
      maxZoom: 19
    }),
    osm: L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19
    }),
    satellite: L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
      attribution: 'Tiles &copy; Esri',
      maxZoom: 19
    }),
    topo: L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenTopoMap (CC-BY-SA)',
      maxZoom: 17
    })
  };

  basemaps.dark.addTo(map);

  // Layer Groups
  const layers = {
    boundary: L.layerGroup().addTo(map),
    drainage: L.layerGroup().addTo(map),
    flood: L.layerGroup().addTo(map),
    stations: L.layerGroup().addTo(map),
    landslide: L.layerGroup().addTo(map),
    shelters: L.layerGroup().addTo(map)
  };

  let boundaryGeoJsonLayer = null;
  const zonePolygonMap = new Map();

  // Helpers
  function getDepthStyle(depth) {
    if (depth >= 1.5) {
      return { color: '#ef4444', fillColor: '#dc2626', fillOpacity: 0.56, classKey: 'critical', label: 'Ngập rất sâu' };
    }
    if (depth >= 0.8) {
      return { color: '#60a5fa', fillColor: '#2563eb', fillOpacity: 0.48, classKey: 'high', label: 'Ngập sâu' };
    }
    if (depth >= 0.3) {
      return { color: '#38bdf8', fillColor: '#0ea5e9', fillOpacity: 0.4, classKey: 'medium', label: 'Ngập trung bình' };
    }
    return { color: '#bae6fd', fillColor: '#7dd3fc', fillOpacity: 0.28, classKey: 'low', label: 'Ngập cục bộ' };
  }

  function currentStep() {
    return DATA.timeline[state.stepIndex];
  }

  function computeZoneSnapshot(zone, factor) {
    const depth = +(zone.peakDepth * factor).toFixed(2);
    // Diện tích & số hộ giảm phi tuyến nhẹ khi nước rút
    const areaFactor = Math.min(1, Math.pow(factor, 0.72));
    const houseFactor = factor < 0.12 ? 0 : Math.min(1, Math.pow(factor, 0.85));
    return {
      depth,
      areaHa: +(zone.areaHa * areaFactor).toFixed(1),
      households: Math.round(zone.households * houseFactor)
    };
  }

  function applyBoundaryGeoJson(geojson) {
    if (!geojson || !geojson.features) return;
    layers.boundary.clearLayers();

    boundaryGeoJsonLayer = L.geoJSON(geojson, {
      style: {
        color: '#f8fafc',
        weight: 2.2,
        dashArray: '7 5',
        opacity: 0.9,
        fillColor: '#38bdf8',
        fillOpacity: 0.05
      },
      onEachFeature: (feature, layer) => {
        const p = feature.properties || {};
        const areaKm2 = p.dien_tich_ ? Number(p.dien_tich_).toFixed(2) : '—';
        const pop = p.dan_so ? Number(p.dan_so).toLocaleString('vi-VN') : '—';
        layer.bindPopup(`
          <div class="popup-head">Ranh giới hành chính chuẩn</div>
          <div class="popup-kv"><span>Đơn vị:</span><strong>${p.loai || 'Phường'} ${p.ten_xa || 'Quy Nhơn Nam'}</strong></div>
          <div class="popup-kv"><span>Mã xã/phường:</span><strong>${p.ma_xa || '—'}</strong></div>
          <div class="popup-kv"><span>Sáp nhập từ:</span><span>${p.sap_nhap || 'Ghềnh Ráng'}</span></div>
          <div class="popup-kv"><span>Diện tích:</span><strong>${areaKm2} km²</strong></div>
          <div class="popup-kv"><span>Dân số:</span><strong>${pop} người</strong></div>
          <div class="popup-kv"><span>Tỉnh/TP:</span><strong>${p.ten_tinh || '—'}</strong></div>
        `);
      }
    }).addTo(layers.boundary);
  }

  function loadBoundaryGeoJson() {
    // Ưu tiên fetch trực tiếp tệp QNN_jonson_wgs84.geojson khi chạy qua HTTP;
    // nếu mở file:// (CORS) sẽ tự động dùng bản nhúng đồng bộ trong window.QNN_BOUNDARY_GEOJSON
    if (window.location.protocol !== 'file:' && typeof fetch === 'function') {
      fetch(encodeURI('data/ranh gioi/QNN_jonson_wgs84.geojson'))
        .then((res) => {
          if (!res.ok) throw new Error('HTTP ' + res.status);
          return res.json();
        })
        .then((geojson) => applyBoundaryGeoJson(geojson))
        .catch(() => {
          if (window.QNN_BOUNDARY_GEOJSON) {
            applyBoundaryGeoJson(window.QNN_BOUNDARY_GEOJSON);
          }
        });
    } else if (window.QNN_BOUNDARY_GEOJSON) {
      applyBoundaryGeoJson(window.QNN_BOUNDARY_GEOJSON);
    }
  }

  // Static Geographic Layers (Boundary, Drainage, Landslides, Shelters)
  function renderStaticLayers() {
    // Accurate Ward Boundary from QNN_jonson_wgs84.geojson
    loadBoundaryGeoJson();

    // Drainage Lines
    DATA.drainageLines.forEach((line) => {
      const poly = L.polyline(line.coords, {
        color: '#22d3ee',
        weight: 3,
        dashArray: '8 6',
        opacity: 0.85
      });
      poly.bindPopup(`<div class="popup-head">Trục thoát lũ</div><div>${line.name}</div>`);
      poly.addTo(layers.drainage);
    });

    // Landslide Points
    DATA.landslides.forEach((ls) => {
      const icon = L.divIcon({
        className: '',
        html: '<div class="custom-marker marker-landslide" style="width:24px;height:24px;">!</div>',
        iconSize: [24, 24],
        iconAnchor: [12, 12]
      });
      const marker = L.marker(ls.coords, { icon });
      marker.bindPopup(`
        <div class="popup-head">Cảnh báo sạt lở: ${ls.name}</div>
        <div class="popup-kv"><span>Mức độ:</span><strong>${ls.severity}</strong></div>
        <div class="popup-kv"><span>Khối lượng:</span><strong>${ls.volumeM3}</strong></div>
        <div class="popup-kv"><span>Tình trạng:</span><span>${ls.status}</span></div>
        <div style="margin-top:6px;color:#cbd5e1;font-size:11.5px">${ls.note}</div>
      `);
      marker.on('click', () => renderLandslideDetail(ls));
      marker.addTo(layers.landslide);
    });

    // Evacuation Shelters
    DATA.shelters.forEach((sh) => {
      const icon = L.divIcon({
        className: '',
        html: '<div class="custom-marker marker-shelter" style="width:24px;height:24px;">+</div>',
        iconSize: [24, 24],
        iconAnchor: [12, 12]
      });
      const marker = L.marker(sh.coords, { icon });
      marker.bindPopup(`
        <div class="popup-head">Điểm sơ tán an toàn</div>
        <div style="font-weight:600;margin-bottom:4px">${sh.name}</div>
        <div class="popup-kv"><span>Sức chứa:</span><strong>${sh.capacity}</strong></div>
        <div class="popup-kv"><span>Hậu cần:</span><span>${sh.facilities}</span></div>
        <div class="popup-kv"><span>Liên hệ:</span><strong>${sh.phone}</strong></div>
      `);
      marker.on('click', () => renderShelterDetail(sh));
      marker.addTo(layers.shelters);
    });
  }

  // Dynamic Flood Zones & Monitoring Stations
  function renderDynamicMapLayers() {
    const step = currentStep();
    layers.flood.clearLayers();
    layers.stations.clearLayers();
    zonePolygonMap.clear();

    // Flood polygons
    DATA.floodZones.forEach((zone) => {
      const snap = computeZoneSnapshot(zone, step.factor);
      const style = getDepthStyle(snap.depth);
      const isSelected = state.selectedZoneId === zone.id;

      const poly = L.polygon(zone.coords, {
        color: isSelected ? '#facc15' : style.color,
        weight: isSelected ? 3 : 1.6,
        fillColor: style.fillColor,
        fillOpacity: style.fillOpacity
      });

      poly.bindPopup(`
        <div class="popup-head">${zone.name}</div>
        <div class="popup-kv"><span>Tiểu khu:</span><strong>${zone.subWard}</strong></div>
        <div class="popup-kv"><span>Độ sâu lúc ${step.label}:</span><strong>${snap.depth.toFixed(2)} m</strong></div>
        <div class="popup-kv"><span>Mức độ:</span><strong>${style.label}</strong></div>
        <div class="popup-kv"><span>Diện tích ngập:</span><strong>${snap.areaHa} ha</strong></div>
        <div class="popup-kv"><span>Hộ bị ảnh hưởng:</span><strong>${snap.households} hộ</strong></div>
      `);

      poly.on('click', () => {
        selectZone(zone.id, false);
      });

      poly.on('mouseover', () => {
        poly.setStyle({ weight: 3, fillOpacity: Math.min(0.75, style.fillOpacity + 0.14) });
      });

      poly.on('mouseout', () => {
        const activeSelected = state.selectedZoneId === zone.id;
        poly.setStyle({
          weight: activeSelected ? 3 : 1.6,
          fillOpacity: style.fillOpacity
        });
      });

      poly.addTo(layers.flood);
      zonePolygonMap.set(zone.id, poly);
    });

    // Stations
    DATA.stations.forEach((st) => {
      const level = +(st.baseLevel + (st.peakLevel - st.baseLevel) * step.factor).toFixed(2);
      const isOverWarn = level >= st.warnLevel;
      const icon = L.divIcon({
        className: '',
        html: `<div class="custom-marker marker-station" style="width:26px;height:26px;background:${isOverWarn ? '#dc2626' : '#0284c7'}">${level.toFixed(1)}</div>`,
        iconSize: [26, 26],
        iconAnchor: [13, 13]
      });

      const marker = L.marker(st.coords, { icon });
      marker.bindPopup(`
        <div class="popup-head">${st.name}</div>
        <div class="popup-kv"><span>Mực nước hiện tại:</span><strong>${level.toFixed(2)} m</strong></div>
        <div class="popup-kv"><span>Ngưỡng cảnh báo:</span><strong>${st.warnLevel.toFixed(2)} m</strong></div>
        <div class="popup-kv"><span>Cường độ mưa trạm:</span><strong>${Math.round(step.rainRate * st.rainFactor)} mm/h</strong></div>
        <div style="margin-top:6px;color:#cbd5e1;font-size:11.5px">${st.note}</div>
      `);
      marker.on('click', () => renderStationDetail(st, level, step));
      marker.addTo(layers.stations);
    });
  }

  // KPI & Header Update
  function updateDashboardMetrics() {
    const step = currentStep();
    el.headerTimestamp.textContent = step.fullTime;
    el.timelinePhaseText.textContent = step.phase;
    el.timelineStepCounter.textContent = `Mốc ${state.stepIndex + 1} / ${DATA.timeline.length}`;
    el.timelineSlider.value = String(state.stepIndex);

    el.alertLevelChip.textContent = step.alertLevel;
    el.alertLevelChip.className = `status-chip ${step.alertClass === 'danger' ? '' : step.alertClass}`;

    let maxDepth = 0;
    let maxLoc = '';
    let totalArea = 0;
    let totalHouseholds = 0;

    DATA.floodZones.forEach((z) => {
      const snap = computeZoneSnapshot(z, step.factor);
      if (snap.depth > maxDepth) {
        maxDepth = snap.depth;
        maxLoc = `${z.subWard} • ${z.name.split('–')[0].trim()}`;
      }
      totalArea += snap.areaHa;
      totalHouseholds += snap.households;
    });

    el.kpiMaxDepth.textContent = `${maxDepth.toFixed(2)} m`;
    el.kpiMaxLoc.textContent = maxLoc || 'Phường Ghềnh Ráng';
    el.kpiRainfall.textContent = `${step.cumRain} mm`;
    el.kpiRainRate.textContent = `+${step.rainRate} mm/h`;
    el.kpiArea.textContent = `${totalArea.toFixed(1)} ha`;
    el.kpiHouseholds.textContent = `${totalHouseholds.toLocaleString('vi-VN')} hộ`;
    el.kpiEvacuated.textContent = `Đã sơ tán: ${step.evacuated} hộ`;

    // Tick highlights
    Array.from(el.timelineTicks.children).forEach((node, idx) => {
      node.classList.toggle('active-tick', idx === state.stepIndex);
    });
  }

  // Left Sidebar Zone List
  function renderZoneCards() {
    const step = currentStep();
    const q = state.searchQuery.trim().toLowerCase();

    const filtered = DATA.floodZones
      .map((z) => {
        const snap = computeZoneSnapshot(z, step.factor);
        const style = getDepthStyle(snap.depth);
        return { zone: z, snap, style };
      })
      .filter(({ zone, style }) => {
        const matchesQuery =
          !q ||
          zone.name.toLowerCase().includes(q) ||
          zone.subWard.toLowerCase().includes(q);
        const matchesSeverity =
          state.severityFilter === 'all' || style.classKey === state.severityFilter;
        return matchesQuery && matchesSeverity;
      })
      .sort((a, b) => b.snap.depth - a.snap.depth);

    el.zoneCountBadge.textContent = `${filtered.length} khu vực`;

    if (filtered.length === 0) {
      el.zoneCardsList.innerHTML = `<div class="empty-hint" style="padding:8px">Không có khu vực nào khớp bộ lọc hiện tại.</div>`;
      return;
    }

    el.zoneCardsList.innerHTML = filtered
      .map(({ zone, snap, style }) => {
        const activeClass = state.selectedZoneId === zone.id ? 'active' : '';
        return `
          <div class="zone-card ${activeClass}" data-zone-id="${zone.id}">
            <div class="zone-card-top">
              <div class="zone-card-title">${zone.name}</div>
              <span class="depth-tag depth-${style.classKey}">${snap.depth.toFixed(2)} m</span>
            </div>
            <div class="zone-card-meta">
              <span>${zone.subWard}</span>
              <span>${snap.households} hộ • ${snap.areaHa} ha</span>
            </div>
          </div>
        `;
      })
      .join('');

    el.zoneCardsList.querySelectorAll('.zone-card').forEach((card) => {
      card.addEventListener('click', () => {
        selectZone(card.dataset.zoneId, true);
      });
    });
  }

  // Sub-ward Impact Bars
  function renderDistrictBars() {
    const step = currentStep();
    const groups = [
      { label: 'Khu vực 2 (Chế Lan Viên)', ids: ['fz-clv'] },
      { label: 'Khu vực 1 (Tây Sơn – Bến xe)', ids: ['fz-bxqn', 'fz-tayson'] },
      { label: 'Khu vực 3 (Hàn Mặc Tử – ADV)', ids: ['fz-hmt', 'fz-adv'] },
      { label: 'Khu vực 5 (Thung lũng Quy Hòa)', ids: ['fz-quyhoa'] },
      { label: 'Khu vực 4 & Bãi Xếp', ids: ['fz-kv4', 'fz-baixep'] }
    ];

    const computed = groups.map((g) => {
      let maxD = 0;
      let houses = 0;
      g.ids.forEach((id) => {
        const z = DATA.floodZones.find((item) => item.id === id);
        if (z) {
          const snap = computeZoneSnapshot(z, step.factor);
          maxD = Math.max(maxD, snap.depth);
          houses += snap.households;
        }
      });
      return { label: g.label, maxD, houses };
    });

    el.districtBars.innerHTML = computed
      .map((item) => {
        const pct = Math.min(100, Math.round((item.maxD / 2.0) * 100));
        const barColor =
          item.maxD >= 1.5 ? '#ef4444' : item.maxD >= 0.8 ? '#3b82f6' : '#38bdf8';
        return `
          <div class="dbar-item">
            <div class="dbar-top">
              <span class="dbar-name">${item.label}</span>
              <span class="dbar-val">${item.maxD.toFixed(2)}m (${item.houses} hộ)</span>
            </div>
            <div class="dbar-track">
              <div class="dbar-fill" style="width:${pct}%;background:${barColor}"></div>
            </div>
          </div>
        `;
      })
      .join('');
  }

  // Right Panel Detail Renderers
  function renderZoneDetail(zoneId) {
    const zone = DATA.floodZones.find((z) => z.id === zoneId);
    if (!zone) return;
    const step = currentStep();
    const snap = computeZoneSnapshot(zone, step.factor);
    const style = getDepthStyle(snap.depth);

    el.selectedDetailBody.innerHTML = `
      <div class="detail-title">${zone.name}</div>
      <div style="font-size:11.5px;color:#94a3b8">${zone.subWard} • Đỉnh lịch sử: ${zone.peakDepth.toFixed(2)} m</div>
      <div class="detail-grid">
        <div class="detail-stat"><span>Độ sâu (${step.label})</span><strong>${snap.depth.toFixed(2)} m</strong></div>
        <div class="detail-stat"><span>Phân cấp</span><strong>${style.label}</strong></div>
        <div class="detail-stat"><span>Diện tích ngập</span><strong>${snap.areaHa} ha</strong></div>
        <div class="detail-stat"><span>Hộ bị ảnh hưởng</span><strong>${snap.households} hộ</strong></div>
      </div>
      <div style="margin-bottom:8px;font-size:12px;color:#cbd5e1"><strong>Nguyên nhân địa hình:</strong> ${zone.cause}</div>
      <div class="detail-note"><strong>Ứng phó đề xuất:</strong> ${zone.recommendation}</div>
    `;
  }

  function renderStationDetail(st, level, step) {
    el.selectedDetailBody.innerHTML = `
      <div class="detail-title">${st.name}</div>
      <div class="detail-grid">
        <div class="detail-stat"><span>Mực nước đo</span><strong>${level.toFixed(2)} m</strong></div>
        <div class="detail-stat"><span>Ngưỡng BĐ</span><strong>${st.warnLevel.toFixed(2)} m</strong></div>
        <div class="detail-stat"><span>Mưa giờ trạm</span><strong>${Math.round(step.rainRate * st.rainFactor)} mm/h</strong></div>
        <div class="detail-stat"><span>Trạng thái</span><strong>${level >= st.warnLevel ? 'Vượt ngưỡng' : 'Bình thường'}</strong></div>
      </div>
      <div class="detail-note">${st.note}</div>
    `;
  }

  function renderLandslideDetail(ls) {
    el.selectedDetailBody.innerHTML = `
      <div class="detail-title">Sạt lở: ${ls.name}</div>
      <div class="detail-grid">
        <div class="detail-stat"><span>Nguy cơ</span><strong>${ls.severity}</strong></div>
        <div class="detail-stat"><span>Khối lượng</span><strong>${ls.volumeM3}</strong></div>
      </div>
      <div style="margin-bottom:8px;font-size:12px;color:#fca5a5"><strong>Hiện trạng:</strong> ${ls.status}</div>
      <div class="detail-note">${ls.note}</div>
    `;
  }

  function renderShelterDetail(sh) {
    el.selectedDetailBody.innerHTML = `
      <div class="detail-title">Điểm sơ tán: ${sh.name}</div>
      <div class="detail-grid">
        <div class="detail-stat"><span>Sức chứa</span><strong>${sh.capacity}</strong></div>
        <div class="detail-stat"><span>Đường dây nóng</span><strong>${sh.phone}</strong></div>
      </div>
      <div class="detail-note"><strong>Trang bị:</strong> ${sh.facilities}</div>
    `;
  }

  function selectZone(zoneId, panToMap) {
    state.selectedZoneId = zoneId;
    renderZoneCards();
    renderZoneDetail(zoneId);
    renderDynamicMapLayers();

    const poly = zonePolygonMap.get(zoneId);
    if (poly && panToMap) {
      map.fitBounds(poly.getBounds().pad(0.65), { animate: true, maxZoom: 16 });
      poly.openPopup();
    }
  }

  // Interactive SVG Hydrograph
  function renderHydrograph() {
    const svg = el.hydrographSvg;
    const W = 360;
    const H = 190;
    const pad = { top: 14, right: 32, bottom: 26, left: 32 };
    const plotW = W - pad.left - pad.right;
    const plotH = H - pad.top - pad.bottom;

    const steps = DATA.timeline;
    const n = steps.length;
    const maxRain = 90;
    const maxLevel = 4.5;

    const xFor = (i) => pad.left + (i / (n - 1)) * plotW;
    const yRain = (r) => pad.top + plotH - (r / maxRain) * plotH;
    const yLvl = (l) => pad.top + plotH - (l / maxLevel) * plotH;

    let gridSvg = '';
    [0, 1.5, 3.0, 4.5].forEach((val) => {
      const y = yLvl(val);
      gridSvg += `<line x1="${pad.left}" y1="${y}" x2="${W - pad.right}" y2="${y}" stroke="rgba(148,163,184,0.14)" stroke-width="1"/>`;
      gridSvg += `<text x="${pad.left - 5}" y="${y + 3}" text-anchor="end" fill="#64748b" font-size="9" font-family="JetBrains Mono">${val.toFixed(1)}m</text>`;
    });

    // Warning threshold line at 3.2m
    const warnY = yLvl(3.2);
    const warnLine = `<line x1="${pad.left}" y1="${warnY}" x2="${W - pad.right}" y2="${warnY}" stroke="#ef4444" stroke-width="1.2" stroke-dasharray="4 3"/>`;

    // Rain bars
    const barW = Math.max(8, plotW / n - 7);
    const barsSvg = steps
      .map((s, i) => {
        const x = xFor(i) - barW / 2;
        const y = yRain(s.rainRate);
        const h = pad.top + plotH - y;
        const active = i === state.stepIndex;
        return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="2" fill="${active ? 'rgba(56,189,248,0.85)' : 'rgba(56,189,248,0.34)'}" class="hydro-hit" data-idx="${i}" style="cursor:pointer"/>`;
      })
      .join('');

    // Water level line + area
    const pts = steps.map((s, i) => `${xFor(i).toFixed(1)},${yLvl(s.streamLevel).toFixed(1)}`);
    const areaPts = `${xFor(0).toFixed(1)},${pad.top + plotH} ${pts.join(' ')} ${xFor(n - 1).toFixed(1)},${pad.top + plotH}`;

    const activeX = xFor(state.stepIndex);
    const activeY = yLvl(steps[state.stepIndex].streamLevel);

    const xLabels = steps
      .map((s, i) => {
        if (i % 3 !== 0 && i !== n - 1) return '';
        const short = s.label.split(' ')[1];
        return `<text x="${xFor(i).toFixed(1)}" y="${H - 7}" text-anchor="middle" fill="${i === state.stepIndex ? '#38bdf8' : '#64748b'}" font-size="9" font-family="JetBrains Mono">${short}</text>`;
      })
      .join('');

    const hitColumns = steps
      .map((s, i) => {
        const colW = plotW / n;
        const x = xFor(i) - colW / 2;
        return `<rect x="${x.toFixed(1)}" y="${pad.top}" width="${colW.toFixed(1)}" height="${plotH}" fill="transparent" class="hydro-col" data-idx="${i}" style="cursor:pointer"/>`;
      })
      .join('');

    svg.innerHTML = `
      ${gridSvg}
      ${warnLine}
      ${barsSvg}
      <polygon points="${areaPts}" fill="rgba(245,158,11,0.14)"/>
      <polyline points="${pts.join(' ')}" fill="none" stroke="#f59e0b" stroke-width="2.2" stroke-linejoin="round"/>
      <line x1="${activeX.toFixed(1)}" y1="${pad.top}" x2="${activeX.toFixed(1)}" y2="${pad.top + plotH}" stroke="#38bdf8" stroke-width="1.2" stroke-dasharray="3 3"/>
      <circle cx="${activeX.toFixed(1)}" cy="${activeY.toFixed(1)}" r="4.5" fill="#f59e0b" stroke="#fff" stroke-width="1.5"/>
      ${xLabels}
      ${hitColumns}
    `;

    svg.querySelectorAll('.hydro-col').forEach((col) => {
      col.addEventListener('click', () => {
        setStepIndex(Number(col.dataset.idx));
      });
      col.addEventListener('mouseenter', () => {
        const idx = Number(col.dataset.idx);
        const s = steps[idx];
        el.hydrographTooltip.hidden = false;
        el.hydrographTooltip.innerHTML = `<strong>${s.label}</strong><br/>Mưa: ${s.rainRate} mm/h • Mực nước: ${s.streamLevel}m`;
      });
      col.addEventListener('mouseleave', () => {
        el.hydrographTooltip.hidden = true;
      });
    });
  }

  // Timeline Controls
  function initTimelineTicks() {
    el.timelineTicks.innerHTML = DATA.timeline
      .map((s, idx) => {
        const show = idx === 0 || idx === 5 || idx === 11;
        return `<span data-idx="${idx}" style="cursor:pointer">${show ? s.label : '•'}</span>`;
      })
      .join('');

    el.timelineTicks.querySelectorAll('span').forEach((sp) => {
      sp.addEventListener('click', () => setStepIndex(Number(sp.dataset.idx)));
    });
  }

  function setStepIndex(idx) {
    const clamped = Math.max(0, Math.min(DATA.timeline.length - 1, idx));
    state.stepIndex = clamped;
    updateDashboardMetrics();
    renderDynamicMapLayers();
    renderZoneCards();
    renderDistrictBars();
    renderHydrograph();
    if (state.selectedZoneId) {
      renderZoneDetail(state.selectedZoneId);
    }
  }

  function togglePlayback() {
    state.isPlaying = !state.isPlaying;
    el.iconPlay.style.display = state.isPlaying ? 'none' : 'block';
    el.iconPause.style.display = state.isPlaying ? 'block' : 'none';

    if (state.isPlaying) {
      state.playTimer = setInterval(() => {
        const next = (state.stepIndex + 1) % DATA.timeline.length;
        setStepIndex(next);
      }, state.speedMs);
    } else {
      clearInterval(state.playTimer);
      state.playTimer = null;
    }
  }

  // CSV Export
  function exportCurrentSnapshotCsv() {
    const step = currentStep();
    const headers = ['Thoi_diem', 'Tieu_khu', 'Khu_vuc_ngap', 'Do_sau_m', 'Dien_tich_ha', 'So_ho_anh_huong', 'Muc_do'];
    const rows = DATA.floodZones.map((z) => {
      const snap = computeZoneSnapshot(z, step.factor);
      const style = getDepthStyle(snap.depth);
      return [
        `"${step.fullTime}"`,
        `"${z.subWard}"`,
        `"${z.name}"`,
        snap.depth.toFixed(2),
        snap.areaHa,
        snap.households,
        `"${style.label}"`
      ].join(',');
    });

    const csvContent = '\uFEFF' + [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `lu-lich-su-2025-ghenh-rang-moc-${state.stepIndex + 1}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  // Event Bindings
  function bindEvents() {
    // Timeline slider & buttons
    el.timelineSlider.addEventListener('input', (e) => {
      setStepIndex(Number(e.target.value));
    });

    el.btnPlayPause.addEventListener('click', togglePlayback);

    el.btnPrevStep.addEventListener('click', () => {
      setStepIndex(state.stepIndex - 1);
    });

    el.btnNextStep.addEventListener('click', () => {
      setStepIndex(state.stepIndex + 1);
    });

    el.btnSpeed.addEventListener('click', () => {
      if (state.speedLabel === '1x') {
        state.speedLabel = '2x';
        state.speedMs = 700;
      } else {
        state.speedLabel = '1x';
        state.speedMs = 1400;
      }
      el.btnSpeed.textContent = state.speedLabel;
      if (state.isPlaying) {
        togglePlayback();
        togglePlayback();
      }
    });

    // Basemap switching
    document.querySelectorAll('.basemap-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.basemap;
        if (key === state.activeBasemap || !basemaps[key]) return;
        map.removeLayer(basemaps[state.activeBasemap]);
        basemaps[key].addTo(map);
        state.activeBasemap = key;
        document.querySelectorAll('.basemap-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
      });
    });

    // Layer toggles
    const layerInputs = [
      ['layerFlood', layers.flood],
      ['layerDrainage', layers.drainage],
      ['layerStations', layers.stations],
      ['layerLandslide', layers.landslide],
      ['layerShelters', layers.shelters],
      ['layerBoundary', layers.boundary]
    ];

    layerInputs.forEach(([inputId, layerGroup]) => {
      const checkbox = document.getElementById(inputId);
      checkbox.addEventListener('change', () => {
        if (checkbox.checked) {
          layerGroup.addTo(map);
        } else {
          map.removeLayer(layerGroup);
        }
      });
    });

    // Search & Severity filter
    el.zoneSearchInput.addEventListener('input', (e) => {
      state.searchQuery = e.target.value;
      renderZoneCards();
    });

    el.severityFilters.querySelectorAll('.filter-pill').forEach((pill) => {
      pill.addEventListener('click', () => {
        state.severityFilter = pill.dataset.level;
        el.severityFilters.querySelectorAll('.filter-pill').forEach((p) => p.classList.remove('active'));
        pill.classList.add('active');
        renderZoneCards();
      });
    });

    // Reset view & fit boundary & export
    el.btnResetView.addEventListener('click', () => {
      map.setView(DATA.center, DATA.zoom, { animate: true });
    });

    if (el.btnFitBoundary) {
      el.btnFitBoundary.addEventListener('click', () => {
        if (!map.hasLayer(layers.boundary)) {
          const cb = document.getElementById('layerBoundary');
          if (cb) cb.checked = true;
          layers.boundary.addTo(map);
        }
        if (boundaryGeoJsonLayer) {
          map.fitBounds(boundaryGeoJsonLayer.getBounds(), { padding: [24, 24], animate: true });
        }
      });
    }

    el.btnExportCsv.addEventListener('click', exportCurrentSnapshotCsv);

    // Legend collapse
    el.btnToggleLegend.addEventListener('click', () => {
      const collapsed = el.legendBody.classList.toggle('collapsed');
      el.btnToggleLegend.textContent = collapsed ? '+' : '−';
    });

    // Mobile drawer toggle
    el.btnToggleDrawer.addEventListener('click', () => {
      el.sidebarRight.classList.toggle('open');
    });
  }

  // Bootstrap
  initTimelineTicks();
  renderStaticLayers();
  bindEvents();
  setStepIndex(state.stepIndex);
})();
