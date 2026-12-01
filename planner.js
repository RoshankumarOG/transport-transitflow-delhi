const $ = id => document.getElementById(id);
const places = new Map();
const landmarks = {'Kashmiri Gate ISBT': [28.6675,77.2282],'Connaught Place': [28.6315,77.2167],'ITO': [28.6289,77.2405],'Hauz Khas': [28.5494,77.2001],'Nehru Place': [28.5491,77.2533],'Dwarka Sec 21': [28.552322,77.056198],'Noida City Centre': [28.574593,77.356117]};
const labels = {fastest:'Fastest journey',cheapest:'Lower fare',least_transfers:'Fewer transfers'};
const escapeHTML = value => String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let mode='mixed', requestId=0, controller, options=[], map, pins, routeLayer, metroLayer, stopLayer, allStops=[], activeField='origin', timer;
let fleet=[], vehicleMarkers=new Map(), vehicleBusy=false;
const point = id => places.get($(id).value);
function status(message,error=false){$('#status').textContent=message;$('#status').classList.toggle('error',error)}
function busy(value){$('#find').disabled=value;$('#find').textContent=value?'Finding your route...':'Find routes'}
function clearResults(){requestId++;controller?.abort();options=[];$('#results').hidden=true;$('#visualRoute').hidden=true;$('#activeRouteCard').hidden=true;routeLayer?.clearLayers()}
function showPins(){pins?.clearLayers();['origin','destination'].forEach((id,i)=>{const p=point(id);if(p)L.circleMarker(p,{color:i===0?'#1b5e20':'#b71c1c',radius:8,fillOpacity:.8}).addTo(pins).bindPopup(id.toUpperCase())});recenter()}
function setPoint(id,latlng,name){places.set(name,latlng);$(id).value=name;showPins();autoPlan()}
function autoPlan(){clearTimeout(timer);if(point('origin')&&point('destination'))timer=setTimeout(plan,300)}
function recenter(){if(!map)return;const points=[point('origin'),point('destination')].filter(Boolean);points.length===2?map.fitBounds(points,{padding:[35,35],maxZoom:14}):map.setView([28.63,77.21],12)}
const fare = r => `${r.fare.total_fare_min}${r.fare.total_fare_min===r.fare.total_fare_max?'':'-'+r.fare.total_fare_max}`;
async function plan(){clearTimeout(timer);clearResults();if(!$('#journeyForm').reportValidity())return;const origin=point('origin'),destination=point('destination');if(!origin||!destination)return status('Select valid origin and destination.',true);busy(true);status('Calculating transit routes...');controller=new AbortController();const currentId=++requestId;try{const res=await fetch('/plan',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({origin:{lat:origin[0],lng:origin[1]},destination:{lat:destination[0],lng:destination[1]},preference:mode}),signal:controller.signal});const data=await res.json();if(currentId!==requestId)return;if(!res.ok||!data.routes?.length)return status(data.error||'No routes found.',true);options=data.routes;status(`Found ${options.length} route options.`);renderRoutes(options);selectRoute(0)}catch(e){if(e.name!=='AbortError')status('Search failed.',true)}finally{if(currentId===requestId)busy(false)}}
function selectRoute(index){const {route:r,label}=options[index];Array.from($('#cards').children).forEach((c,i)=>c.setAttribute('aria-pressed',String(i===index)));routeLayer?.clearLayers();if(map&&r.polyline.length){const poly=L.polyline(r.polyline,{color:'#235e4b',weight:5}).addTo(routeLayer);map.fitBounds(poly.getBounds(),{padding:[35,35]});}showVisual(r);showActiveCard(r,label);startNavigation(r);}
function showVisual(r){const v=$('#visualRoute');v.hidden=false;v.innerHTML=r.legs.map((l,i)=>`<div class="visual-step ${l.type}"><div class="v-icon">${l.type==='walk'?'🚶':l.type==='bus'?'🚌':'🚇'}</div><div class="v-line"></div><div class="v-details"><strong>${escapeHTML(l.type.toUpperCase())} ${l.line?escapeHTML(l.line):''}</strong><div>${escapeHTML(l.from)} → ${escapeHTML(l.to)}</div><small>${l.duration_min} min • ${l.stops?l.stops.length:0} stops</small></div></div>`).join('')}
function showActiveCard(r,label){const card=$('#activeRouteCard');card.hidden=false;card.innerHTML=`<div class="active-badge">${escapeHTML(labels[label]||'Recommended')}</div><h3>${r.duration_min} mins • ₹${fare(r)}</h3><p>${r.legs.length} legs • ${r.transfers} transfers</p>`}
function renderRoutes(routes){const cards=$('#cards');cards.innerHTML='';routes.forEach(({label,route:r},i)=>{const btn=document.createElement('button');btn.className='card';btn.setAttribute('aria-pressed',String(i===0));btn.innerHTML=`<div class="card-header"><span class="badge">${escapeHTML(labels[label]||label)}</span><strong>${r.duration_min} mins</strong></div><div class="card-body">₹${fare(r)} • ${r.transfers} transfers</div>`;btn.onclick=()=>selectRoute(i);cards.appendChild(btn)});$('#results').hidden=false}
function vehicleIcon(bearing){return L.divIcon({className:'vehicle-marker',iconSize:[28,38],iconAnchor:[14,19],html:`<div class="v-pin" style="transform:rotate(${bearing||0}deg)">🚌</div>`})}
function drawVehicles(){if(!map)return;const now=Date.now()/1000;const occupied=new Set();const bounds=map.getBounds();fleet.forEach(v=>{const age=now-v.ts;if(age>180)return;const pos=[v.lat,v.lng];if(!bounds.contains(pos))return;let key=`${v.lat.toFixed(4)},${v.lng.toFixed(4)}`;while(occupied.has(key)){pos[0]+=0.00008;pos[1]+=0.00008;key=`${pos[0].toFixed(4)},${pos[1].toFixed(4)}`}occupied.add(key);let m=vehicleMarkers.get(v.vehicle_id);if(m){m.setLatLng(pos)}else{m=L.marker(pos,{icon:vehicleIcon(v.bearing)}).addTo(map);m.bindPopup(`Bus ${escapeHTML(v.route_id||'Live')}`);vehicleMarkers.set(v.vehicle_id,m)}})}
async function refreshVehicles(){if(vehicleBusy||!document.hidden)return;vehicleBusy=true;try{const res=await fetch('/vehicles');if(res.ok){fleet=await res.json();drawVehicles()}}catch(e){}finally{vehicleBusy=false}}
async function drawStops(){if(!map)return;stopLayer.clearLayers();if(!$('#stopOverlay').checked||map.getZoom()<13)return;allStops.forEach(s=>{L.circleMarker([s.lat,s.lng],{radius:4,color:'#183c37',fillColor:'#fff',fillOpacity:1}).addTo(stopLayer).bindPopup(`Stop: ${escapeHTML(s.name)}`)})}
async function initialize(){try{[allStops]=await Promise.all([fetch('/stops').then(r=>r.json()).catch(()=>[])]);}catch(e){}if(typeof L==='undefined')return;map=L.map('map',{preferCanvas:true}).setView([28.63,77.21],12);L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OpenStreetMap'}).addTo(map);pins=L.layerGroup().addTo(map);routeLayer=L.layerGroup().addTo(map);metroLayer=L.layerGroup().addTo(map);stopLayer=L.layerGroup().addTo(map);map.on('click',e=>{setPoint(activeField,e.latlng,`Point (${e.latlng.lat.toFixed(3)}, ${e.latlng.lng.toFixed(3)})`)});$('#locate').onclick=()=>recenterUserLocation();$('#fit').onclick=recenter;$('#stopOverlay').onchange=drawStops;map.on('moveend zoomend',drawStops);initLiveLocation()}

let userLocation = null, userMarker = null, accuracyCircle = null, navPolyline = null, watchId = null, isNavigating = false, isFollowingUser = false, currentRoute = null, currentLegIndex = 0;

function haversineDistance(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat/2)*Math.sin(dLat/2) + Math.cos(lat1*Math.PI/180)*Math.cos(lat2*Math.PI/180)*Math.sin(dLon/2)*Math.sin(dLon/2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
}

function initLiveLocation() {
  if (!navigator.geolocation) {
    status('Geolocation is not supported by your browser.', true);
    return;
  }
  const customIcon = L.divIcon({
    className: 'user-location-wrapper',
    html: '<div class="user-location-marker"><div class="user-location-dot"></div><div class="user-location-pulse"></div></div>',
    iconSize: [20, 20],
    iconAnchor: [10, 10]
  });
  watchId = navigator.geolocation.watchPosition(
    (pos) => {
      const lat = pos.coords.latitude, lng = pos.coords.longitude, accuracy = pos.coords.accuracy;
      userLocation = { lat, lng, accuracy };
      if (map) {
        if (!userMarker) {
          userMarker = L.marker([lat, lng], { icon: customIcon, zIndexOffset: 1000 }).addTo(map).bindPopup('<b>Your Live Location</b>');
          if (!currentRoute) map.setView([lat, lng], 14);
        } else {
          userMarker.setLatLng([lat, lng]);
        }
        if (!accuracyCircle) {
          accuracyCircle = L.circle([lat, lng], { radius: accuracy, color: '#1a73e8', fillColor: '#1a73e8', fillOpacity: 0.15, weight: 1 }).addTo(map);
        } else {
          accuracyCircle.setLatLng([lat, lng]);
          accuracyCircle.setRadius(accuracy);
        }
        if (isFollowingUser) {
          map.setView([lat, lng]);
        }
        if (isNavigating) {
          updateNavigationUI();
        }
      }
    },
    (err) => {
      console.warn('Geolocation error:', err.message);
      status('Location unavailable: ' + err.message, true);
    },
    { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 }
  );
}

function recenterUserLocation() {
  if (!navigator.geolocation) return status('Geolocation unavailable.', true);
  if (userLocation && map) {
    map.setView([userLocation.lat, userLocation.lng], 15);
    status('Centered on your live location.');
  } else {
    status('Requesting live location...');
    navigator.geolocation.getCurrentPosition(
      p => {
        const lat = p.coords.latitude, lng = p.coords.longitude;
        userLocation = { lat, lng, accuracy: p.coords.accuracy };
        if (map) map.setView([lat, lng], 15);
        status('Centered on your live location.');
      },
      e => status('Location unavailable: ' + e.message, true),
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }
}

function getStopCoords(stopName, polyline) {
  if (landmarks[stopName]) return landmarks[stopName];
  if (allStops && allStops.length) {
    const s = allStops.find(x => x.name === stopName || x.stop_name === stopName || (Array.isArray(x) && x[2] === stopName));
    if (s) return Array.isArray(s) ? [s[0], s[1]] : [s.lat, s.lng];
  }
  if (polyline && polyline.length) return polyline[Math.min(currentLegIndex + 1, polyline.length - 1)];
  return point('destination') || [28.63, 77.21];
}

function startNavigation(r) {
  currentRoute = r;
  currentLegIndex = 0;
  isNavigating = true;
  showNavigationPanel();
}

function showNavigationPanel() {
  const panel = $('#navigationPanel');
  if (panel) {
    panel.style.display = 'block';
    updateNavigationUI();
  }
}

function hideNavigationPanel() {
  const panel = $('#navigationPanel');
  if (panel) panel.style.display = 'none';
  if (navPolyline && map) {
    map.removeLayer(navPolyline);
    navPolyline = null;
  }
  isNavigating = false;
  isFollowingUser = false;
}

function updateNavigationUI() {
  const panel = $('#navigationPanel');
  if (!panel || !currentRoute) return;
  const legs = currentRoute.legs || [];
  if (currentLegIndex >= legs.length) {
    panel.innerHTML = `<div class="nav-banner-header"><span class="nav-banner-title">🎉 Destination Reached</span><button id="stopNavBtn" class="nav-btn">Done</button></div><div class="nav-banner-next-step">You have arrived at your destination!</div>`;
    const stopBtn = $('#stopNavBtn');
    if (stopBtn) stopBtn.onclick = hideNavigationPanel;
    if (navPolyline && map) { map.removeLayer(navPolyline); navPolyline = null; }
    return;
  }
  const currentLeg = legs[currentLegIndex];
  const legType = (currentLeg.type || currentLeg.mode || 'walk').toLowerCase();
  let stepIcon = '🚶', modeLabel = 'Walk';
  if (legType.includes('bus')) { stepIcon = '🚌'; modeLabel = `Board Bus ${currentLeg.line || currentLeg.route || ''}`; }
  else if (legType.includes('metro')) { stepIcon = '🚇'; modeLabel = `Board Metro ${currentLeg.line || currentLeg.route || ''}`; }
  else if (legType.includes('transfer')) { stepIcon = '🔄'; modeLabel = 'Transfer'; }
  const stepInstruction = `${modeLabel} to ${currentLeg.to || currentLeg.to_stop || 'next stop'}`;
  let targetCoords = currentLeg.to_coords || getStopCoords(currentLeg.to || currentLeg.to_stop, currentRoute.polyline);

  let distText = 'Calculating distance...';
  if (userLocation && targetCoords) {
    const distMeters = haversineDistance(userLocation.lat, userLocation.lng, targetCoords[0], targetCoords[1]);
    distText = distMeters < 1000 ? `${Math.round(distMeters)} m` : `${(distMeters / 1000).toFixed(1)} km`;
    if (distMeters < 30 && currentLegIndex < legs.length - 1) {
      currentLegIndex++;
      updateNavigationUI();
      return;
    }
    if (map) {
      if (navPolyline) map.removeLayer(navPolyline);
      navPolyline = L.polyline([[userLocation.lat, userLocation.lng], targetCoords], { color: '#1a73e8', weight: 4, dashArray: '8, 8', opacity: 0.9 }).addTo(map);
    }
  }

  let remainingMin = currentLeg.duration_min || 5;
  for (let i = currentLegIndex + 1; i < legs.length; i++) {
    remainingMin += (legs[i].duration_min || 5);
  }

  panel.innerHTML = `<div class="nav-banner-header"><span class="nav-banner-title">📍 Live Navigation</span><div style="display:flex;gap:6px;"><button id="navToggle" class="nav-btn ${isFollowingUser?'active':''}">${isFollowingUser ? 'Following Me 🎯' : 'Start Navigation / Follow Me 🧭'}</button><button id="stopNavBtn" class="nav-btn" style="background:#5f6368;">Exit</button></div></div><div class="nav-banner-next-step"><span style="font-size:18px;">${stepIcon}</span> <span><b>Next step:</b> ${stepInstruction}</span></div><div class="nav-banner-metrics"><span>📏 Distance: <b>${distText}</b></span><span>⏱️ ETA: <b>~${remainingMin} min</b> (${legs.length - currentLegIndex} leg${legs.length - currentLegIndex > 1 ? 's' : ''} left)</span></div>`;

  const navToggle = $('#navToggle');
  if (navToggle) {
    navToggle.onclick = () => {
      isNavigating = true;
      isFollowingUser = !isFollowingUser;
      if (isFollowingUser && userLocation && map) map.setView([userLocation.lat, userLocation.lng], 16);
      updateNavigationUI();
    };
  }
  const stopNavBtn = $('#stopNavBtn');
  if (stopNavBtn) stopNavBtn.onclick = hideNavigationPanel;
}

document.addEventListener('DOMContentLoaded', initialize);
