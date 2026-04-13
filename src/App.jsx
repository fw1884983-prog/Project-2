import { useEffect, useMemo, useRef, useState } from 'react'
import L from 'leaflet'
import { bundRouteGeoJSON, poiList } from './data/bundData'
import './App.css'

const TRIGGER_DISTANCE_METERS = 120

const routeLatLngs = bundRouteGeoJSON.geometry.coordinates.map(([lng, lat]) => [lat, lng])

const haversineDistance = (a, b) => {
  const toRad = (value) => (value * Math.PI) / 180
  const earthRadius = 6371000
  const dLat = toRad(b.lat - a.lat)
  const dLng = toRad(b.lng - a.lng)
  const lat1 = toRad(a.lat)
  const lat2 = toRad(b.lat)

  const x =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) * Math.sin(dLng / 2)

  return 2 * earthRadius * Math.asin(Math.sqrt(x))
}

const interpolateOnRoute = (progress) => {
  const bounded = Math.min(100, Math.max(0, progress))
  const segmentCount = routeLatLngs.length - 1
  const exactIndex = (bounded / 100) * segmentCount
  const fromIndex = Math.floor(exactIndex)
  const toIndex = Math.min(fromIndex + 1, segmentCount)
  const t = exactIndex - fromIndex

  const [fromLat, fromLng] = routeLatLngs[fromIndex]
  const [toLat, toLng] = routeLatLngs[toIndex]

  return {
    lat: fromLat + (toLat - fromLat) * t,
    lng: fromLng + (toLng - fromLng) * t,
    heading: Math.atan2(toLat - fromLat, toLng - fromLng)
  }
}

const formatClock = (date = new Date()) => {
  const h = `${date.getHours()}`.padStart(2, '0')
  const m = `${date.getMinutes()}`.padStart(2, '0')
  const s = `${date.getSeconds()}`.padStart(2, '0')
  return `${h}:${m}:${s}`
}

const makeCarIcon = (heading) =>
  L.divIcon({
    className: 'car-div-icon',
    html: `<div class="car-marker" style="transform: rotate(${heading}rad)">🚕</div>`,
    iconSize: [24, 24],
    iconAnchor: [12, 12]
  })

function App() {
  const mapRef = useRef(null)
  const carMarkerRef = useRef(null)
  const routeRef = useRef(null)
  const poiLayerRef = useRef(null)
  const filmstripRef = useRef(null)

  const [progress, setProgress] = useState(0)
  const [discoveredPoiIds, setDiscoveredPoiIds] = useState([])
  const [keywordNodes, setKeywordNodes] = useState([])
  const [knowledgeItems, setKnowledgeItems] = useState([])
  const [filmFrames, setFilmFrames] = useState([])
  const [dragOverFrameId, setDragOverFrameId] = useState(null)
  const [activeFrameId, setActiveFrameId] = useState(null)
  const [showSettlement, setShowSettlement] = useState(false)

  const discoveredSet = useMemo(() => new Set(discoveredPoiIds), [discoveredPoiIds])
  const carPosition = useMemo(() => interpolateOnRoute(progress), [progress])

  const filledFrames = useMemo(
    () => filmFrames.filter((frame) => frame.keywords.length > 0 || frame.media.length > 0),
    [filmFrames]
  )

  const keywordCloud = useMemo(() => {
    const counter = new Map()
    for (const frame of filledFrames) {
      for (const keyword of frame.keywords) {
        counter.set(keyword, (counter.get(keyword) || 0) + 1)
      }
    }
    return [...counter.entries()].sort((a, b) => b[1] - a[1])
  }, [filledFrames])

  const routePolylinePoints = useMemo(() => {
    const minLat = Math.min(...routeLatLngs.map((item) => item[0]))
    const maxLat = Math.max(...routeLatLngs.map((item) => item[0]))
    const minLng = Math.min(...routeLatLngs.map((item) => item[1]))
    const maxLng = Math.max(...routeLatLngs.map((item) => item[1]))
    const width = 600
    const height = 220

    return routeLatLngs
      .map(([lat, lng]) => {
        const x = ((lng - minLng) / (maxLng - minLng || 1)) * (width - 20) + 10
        const y = ((maxLat - lat) / (maxLat - minLat || 1)) * (height - 20) + 10
        return `${x},${y}`
      })
      .join(' ')
  }, [])

  useEffect(() => {
    if (mapRef.current) return
    const initialCar = interpolateOnRoute(0)

    mapRef.current = L.map('bund-map', {
      zoomControl: false,
      attributionControl: true
    }).setView([31.2448, 121.4935], 15)

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors'
    }).addTo(mapRef.current)

    routeRef.current = L.polyline(routeLatLngs, {
      color: '#2d6cdf',
      weight: 6,
      opacity: 0.8
    }).addTo(mapRef.current)

    poiLayerRef.current = L.layerGroup().addTo(mapRef.current)
    carMarkerRef.current = L.marker([initialCar.lat, initialCar.lng], {
      icon: makeCarIcon(initialCar.heading)
    }).addTo(mapRef.current)
  }, [])

  useEffect(() => {
    if (!poiLayerRef.current) return
    poiLayerRef.current.clearLayers()

    poiList.forEach((poi) => {
      const isHit = discoveredSet.has(poi.id)
      L.circleMarker([poi.coordinates[1], poi.coordinates[0]], {
        radius: isHit ? 8 : 5,
        color: isHit ? '#f97316' : '#52525b',
        fillColor: isHit ? '#fb923c' : '#71717a',
        fillOpacity: 0.85,
        weight: 1
      })
        .bindTooltip(`${poi.name} · ${poi.category}`)
        .addTo(poiLayerRef.current)
    })
  }, [discoveredSet])

  useEffect(() => {
    if (!carMarkerRef.current || !mapRef.current) return
    carMarkerRef.current.setLatLng([carPosition.lat, carPosition.lng])
    carMarkerRef.current.setIcon(makeCarIcon(carPosition.heading))
    mapRef.current.panTo([carPosition.lat, carPosition.lng], {
      animate: true,
      duration: 0.4
    })
  }, [carPosition])

  useEffect(() => {
    poiList.forEach((poi) => {
      if (discoveredSet.has(poi.id)) return
      const distance = haversineDistance(
        { lat: carPosition.lat, lng: carPosition.lng },
        { lat: poi.coordinates[1], lng: poi.coordinates[0] }
      )

      if (distance < TRIGGER_DISTANCE_METERS) {
        setDiscoveredPoiIds((prev) => [...prev, poi.id])
        setKeywordNodes((prev) => {
          const next = [...prev]
          poi.keywords.forEach((keyword, index) => {
            next.push({
              id: `${poi.id}-keyword-${index}`,
              poiId: poi.id,
              poiName: poi.name,
              text: keyword
            })
          })
          return next
        })
        setKnowledgeItems((prev) => [poi, ...prev.filter((item) => item.id !== poi.id)])
        setFilmFrames((prev) => [
          ...prev,
          {
            id: `frame-${poi.id}`,
            poiId: poi.id,
            poiName: poi.name,
            timestamp: formatClock(),
            keywords: [],
            media: []
          }
        ])
      }
    })
  }, [carPosition, discoveredSet])

  useEffect(() => {
    if (!filmstripRef.current) return
    filmstripRef.current.scrollTo({
      left: filmstripRef.current.scrollWidth,
      behavior: 'smooth'
    })
  }, [filmFrames.length])

  const handleProgressChange = (event) => {
    const nextProgress = Number(event.target.value)
    setProgress(nextProgress)
    if (nextProgress === 100) {
      setShowSettlement(true)
    }
  }

  const handleDropToFrame = (frameId, event) => {
    event.preventDefault()
    const payload = event.dataTransfer.getData('text/plain')
    setDragOverFrameId(null)
    if (!payload) return

    try {
      const parsed = JSON.parse(payload)
      setFilmFrames((prev) =>
        prev.map((frame) => {
          if (frame.id !== frameId) return frame
          if (parsed.type === 'keyword') {
            if (frame.keywords.includes(parsed.text)) return frame
            return { ...frame, keywords: [...frame.keywords, parsed.text] }
          }
          if (parsed.type === 'media') {
            if (frame.media.some((item) => item.imageUrl === parsed.imageUrl)) return frame
            return {
              ...frame,
              media: [
                ...frame.media,
                {
                  title: parsed.title,
                  imageUrl: parsed.imageUrl,
                  encyclopediaUrl: parsed.encyclopediaUrl
                }
              ]
            }
          }
          return frame
        })
      )
    } catch {
      // 忽略无效拖拽内容
    }
  }

  const activeFrame = filmFrames.find((frame) => frame.id === activeFrameId)

  return (
    <div className="app-shell">
      <aside className="left-panel">
        <div className="panel-title">Keyword Bin</div>
        <div className="panel-subtitle">触发后生成关键词节点（可拖拽）</div>
        <div className="keyword-list">
          {keywordNodes.length === 0 && (
            <div className="empty-tip">暂无关键词，先拖动进度条沿外滩行驶</div>
          )}
          {keywordNodes.map((keyword) => (
            <div
              key={keyword.id}
              className="keyword-chip"
              draggable
              onDragStart={(event) => {
                event.dataTransfer.setData(
                  'text/plain',
                  JSON.stringify({
                    type: 'keyword',
                    text: keyword.text,
                    poiName: keyword.poiName
                  })
                )
              }}
            >
              <span className="chip-main">{keyword.text}</span>
              <span className="chip-sub">{keyword.poiName}</span>
            </div>
          ))}
        </div>
      </aside>

      <main className="center-stage">
        <div id="bund-map" />
      </main>

      <aside className="right-panel">
        <div className="panel-title">Knowledge Panel</div>
        <div className="panel-subtitle">触发后推送百科图文（图片可拖拽）</div>
        <div className="knowledge-list">
          {knowledgeItems.length === 0 && (
            <div className="empty-tip">暂无百科卡片，靠近触发点后会自动出现</div>
          )}
          {knowledgeItems.map((item) => (
            <article key={item.id} className="knowledge-card">
              <img
                src={item.imageUrl}
                alt={item.name}
                draggable
                onDragStart={(event) => {
                  event.dataTransfer.setData(
                    'text/plain',
                    JSON.stringify({
                      type: 'media',
                      title: item.name,
                      imageUrl: item.imageUrl,
                      encyclopediaUrl: item.encyclopediaUrl
                    })
                  )
                }}
              />
              <div className="knowledge-meta">
                <h4>{item.name}</h4>
                <p>{item.description}</p>
                <a href={item.encyclopediaUrl} target="_blank" rel="noreferrer">
                  查看百科
                </a>
              </div>
            </article>
          ))}
        </div>
      </aside>

      <footer className="bottom-filmstrip">
        <div className="progress-header">
          <div className="progress-label">
            行程进度：<strong>{progress}%</strong>
          </div>
          <input
            type="range"
            min="0"
            max="100"
            value={progress}
            onChange={handleProgressChange}
          />
        </div>
        <div className="filmstrip-row" ref={filmstripRef}>
          {filmFrames.length === 0 && (
            <div className="film-empty">暂无胶片，触发点命中后将自动生成空白胶片</div>
          )}
          {filmFrames.map((frame) => (
            <button
              type="button"
              key={frame.id}
              className={`film-frame ${dragOverFrameId === frame.id ? 'drag-over' : ''}`}
              onDragOver={(event) => {
                event.preventDefault()
                setDragOverFrameId(frame.id)
              }}
              onDragLeave={() => setDragOverFrameId(null)}
              onDrop={(event) => handleDropToFrame(frame.id, event)}
              onClick={() => setActiveFrameId(frame.id)}
            >
              <div className="frame-top">
                <span>{frame.poiName}</span>
                <span>{frame.timestamp}</span>
              </div>
              <div className="frame-preview">
                {frame.media[0] ? (
                  <img src={frame.media[0].imageUrl} alt={frame.media[0].title} />
                ) : (
                  <div className="placeholder">空白胶片</div>
                )}
              </div>
              <div className="frame-tags">
                <span>关键词 {frame.keywords.length}</span>
                <span>图片 {frame.media.length}</span>
              </div>
            </button>
          ))}
        </div>
      </footer>

      {activeFrame && (
        <div className="frame-modal-backdrop" onClick={() => setActiveFrameId(null)}>
          <div className="frame-modal" onClick={(event) => event.stopPropagation()}>
            <h3>{activeFrame.poiName} · 胶片详情</h3>
            <p className="frame-time">记录时间：{activeFrame.timestamp}</p>
            <div className="modal-body">
              <section>
                <h4>已收集关键词</h4>
                {activeFrame.keywords.length === 0 ? (
                  <p>尚未拖入关键词</p>
                ) : (
                  <div className="chips-wrap">
                    {activeFrame.keywords.map((keyword) => (
                      <span key={keyword}>{keyword}</span>
                    ))}
                  </div>
                )}
              </section>
              <section>
                <h4>已收集图片</h4>
                {activeFrame.media.length === 0 ? (
                  <p>尚未拖入图片</p>
                ) : (
                  <div className="media-grid">
                    {activeFrame.media.map((item) => (
                      <a key={item.imageUrl} href={item.encyclopediaUrl} target="_blank" rel="noreferrer">
                        <img src={item.imageUrl} alt={item.title} />
                        <span>{item.title}</span>
                      </a>
                    ))}
                  </div>
                )}
              </section>
            </div>
          </div>
        </div>
      )}

      {showSettlement && (
        <div className="settlement-backdrop">
          <div className="settlement-panel">
            <div className="settlement-head">
              <h2>行程结束 · Robotaxi 旅行日志</h2>
              <button type="button" onClick={() => setShowSettlement(false)}>
                关闭
              </button>
            </div>

            <div className="settlement-grid">
              <section className="settlement-card">
                <h3>行走轨迹图</h3>
                <svg viewBox="0 0 600 220">
                  <polyline points={routePolylinePoints} fill="none" stroke="#2d6cdf" strokeWidth="6" />
                </svg>
              </section>

              <section className="settlement-card">
                <h3>填充后胶片流</h3>
                <div className="settlement-film-list">
                  {filledFrames.length === 0 && <p>本次未填充胶片内容，可回退进度继续补全。</p>}
                  {filledFrames.map((frame) => (
                    <div key={frame.id} className="settlement-film-item">
                      <strong>
                        {frame.poiName} · {frame.timestamp}
                      </strong>
                      <p>关键词：{frame.keywords.join(' / ') || '无'}</p>
                      {frame.media[0] && <img src={frame.media[0].imageUrl} alt={frame.media[0].title} />}
                    </div>
                  ))}
                </div>
              </section>

              <section className="settlement-card">
                <h3>关键词云</h3>
                <div className="keyword-cloud">
                  {keywordCloud.length === 0 && <p>暂无关键词词云数据</p>}
                  {keywordCloud.map(([keyword, count]) => (
                    <span key={keyword} style={{ fontSize: `${12 + count * 7}px` }}>
                      {keyword}
                    </span>
                  ))}
                </div>
              </section>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default App
