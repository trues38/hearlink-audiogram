import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import jsPDF from "jspdf";
import html2canvas from "html2canvas"; // TODO: UI 전체 PDF 캡처용 (추후 사용 예정)

/**
 * 🎧 보청기 CRM 청력도 입력 시스템 (React + Canvas)
 * --------------------------------------------------------
 * - 클릭: 포인트 추가 또는 수정
 * - 드래그: 포인트 이동
 * - 더블클릭: 포인트 삭제
 * - 툴팁 표시, JSON/PNG 내보내기, 반응형 캔버스 포함
 * 
 * ✅ HearLink SaaS 내 고객별 청력 입력용 컴포넌트
 */

const FREQS = [125, 250, 500, 1000, 2000, 4000, 8000];
const DBS = [-10, -5, 0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80, 85, 90, 95, 100, 105, 110, 115, 120];
const PADDING = { top: 40, right: 40, bottom: 64, left: 80 };
const HIT_TOLERANCE_PX = 12;

// === 2. 타입 정의 (JSDoc) ===
/**
 * @typedef {number} Freq - 주파수 (Hz)
 * @typedef {number} Db - 데시벨 (dB)
 * @typedef {{frequency: Freq, db: Db}} Point - 청력 포인트
 * @typedef {"left" | "right"} Ear - 귀 구분
 * @typedef {"AC" | "BC" | "UA"} TestType - 검사 종류 (기도/골도/무응답)
 * @typedef {{AC: Point[], BC: Point[], UA: Point[]}} EarData - 귀별 데이터
 */

export default function AudiogramInput() {
  // === 3. State 통합 (단일 객체로 관리) ===
  const [data, setData] = useState({
    left: { AC: [], BC: [], UA: [] },
    right: { AC: [], BC: [], UA: [] }
  });
  const [selectedEar, setSelectedEar] = useState("left");
  const [selectedTest, setSelectedTest] = useState("AC");

  // === 4. Refs ===
  const wrapRef = useRef(null);
  const canvasRef = useRef(null);
  const draggingRef = useRef(null);

  // === 5. 캔버스 크기 관리 ===
  const [cssSize, setCssSize] = useState({ width: 560, height: 420 });

  // === 6. 유틸리티: 데이터 접근 헬퍼 (중복 코드 제거) ===
  /**
   * 특정 귀/검사 종류의 데이터를 가져옴
   * @param {Ear} ear 
   * @param {TestType} test 
   * @returns {Point[]}
   */
  const getData = useCallback((ear, test) => {
    return data[ear][test];
  }, [data]);

  /**
   * 특정 귀/검사 종류의 데이터를 업데이트
   * @param {Ear} ear 
   * @param {TestType} test 
   * @param {Point[]} newData 
   */
  const updateData = useCallback((ear, test, newData) => {
    setData(prev => ({
      ...prev,
      [ear]: {
        ...prev[ear],
        [test]: newData
      }
    }));
  }, []);

  // === 7. 좌표 변환 로직 (메모이제이션) ===
  
  // 로그 스케일 변환 (주파수)
  const freqPos01 = useMemo(() => {
    const minL = Math.log10(FREQS[0]);
    const maxL = Math.log10(FREQS[FREQS.length - 1]);
    const to01 = (f) => (Math.log10(f) - minL) / (maxL - minL);
    return FREQS.map((f) => to01(f));
  }, []);

  // 차트 영역 계산
  const chartRect = useMemo(() => {
    const innerW = cssSize.width - PADDING.left - PADDING.right;
    const innerH = cssSize.height - PADDING.top - PADDING.bottom;
    const side = Math.min(innerW, innerH) * 0.9;
    const x = PADDING.left + (innerW - side) / 2;
    const y = PADDING.top + (innerH - side) / 2 - 10;
    return { x, y, w: side, h: side };
  }, [cssSize]);

  // 주파수 → X좌표
  const freqToX = useCallback((f) => {
    const index = FREQS.indexOf(f);
    const t = index / (FREQS.length - 1);
    const marginRatio = 0.02;
    return chartRect.x + (marginRatio + t * (1 - 2 * marginRatio)) * chartRect.w;
  }, [chartRect]);

  // 데시벨 → Y좌표
  const dbToY = useCallback((db) => {
    const index = DBS.indexOf(db);
    const t = index / (DBS.length - 1);
    const marginRatio = 0.02;
    return chartRect.y + (marginRatio + t * (1 - 2 * marginRatio)) * chartRect.h;
  }, [chartRect]);

  // X좌표 → 가장 가까운 주파수
  const xyToNearestFreq = useCallback((x) => {
    const xs = FREQS.map((f) => freqToX(f));
    let bestI = 0;
    let bestD = Infinity;
    xs.forEach((vx, i) => {
      const d = Math.abs(vx - x);
      if (d < bestD) {
        bestD = d;
        bestI = i;
      }
    });
    return FREQS[bestI];
  }, [freqToX]);

  // Y좌표 → 가장 가까운 데시벨
  const yToNearestDb = useCallback((y) => {
    const t = (y - chartRect.y) / chartRect.h;
    const idx = Math.round(t * (DBS.length - 1));
    const c = Math.max(0, Math.min(DBS.length - 1, idx));
    return DBS[c];
  }, [chartRect]);

  // 포인트 → 캔버스 좌표
  const getCanvasPt = useCallback((f, db) => ({ 
    x: freqToX(f), 
    y: dbToY(db) 
  }), [freqToX, dbToY]);

  // === 8. 캔버스 리사이징 (HiDPI 대응) ===
  useEffect(() => {
    if (!wrapRef.current) return;
    const obs = new ResizeObserver((entries) => {
      const r = entries[0].contentRect;
      const width = Math.max(640, Math.floor(r.width));
      const height = Math.max(480, Math.floor(r.width * 0.66));
      setCssSize({ width, height });
    });
    obs.observe(wrapRef.current);
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.style.width = `${cssSize.width}px`;
    canvas.style.height = `${cssSize.height}px`;
    canvas.width = Math.floor(cssSize.width * dpr);
    canvas.height = Math.floor(cssSize.height * dpr);
    const ctx = canvas.getContext("2d");
    if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }, [cssSize]);

  // === 9. 캔버스 그리기 (useCallback으로 최적화) ===
  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const W = cssSize.width;
    const H = cssSize.height;
    const { x, y, w, h } = chartRect;

    // 배경 초기화
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, W, H);

    // === 그리드 선 ===
    ctx.strokeStyle = "#dcdcdc";
    ctx.lineWidth = 1;
    FREQS.forEach((f) => {
      const vx = freqToX(f);
      ctx.beginPath();
      ctx.moveTo(vx, y);
      ctx.lineTo(vx, y + h);
      ctx.stroke();
    });
    DBS.forEach((db) => {
      const vy = dbToY(db);
      ctx.beginPath();
      ctx.moveTo(x, vy);
      ctx.lineTo(x + w, vy);
      if (db % 10 !== 0) {
        ctx.strokeStyle = '#efefef';
        ctx.lineWidth = 0.5;
      } else {
        ctx.strokeStyle = '#dcdcdc';
        ctx.lineWidth = 1;
      }
      ctx.stroke();
    });

    // === 축선 및 레이블 ===
    ctx.strokeStyle = "#000";
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, w, h);
    ctx.fillStyle = "#000";
    ctx.font = "12px Arial";
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    FREQS.forEach((f) => {
      ctx.fillText(`${f}Hz`, freqToX(f), y + h + 4);
    });
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    DBS.forEach((db) => {
      if (db % 10 === 0) ctx.fillText(`${db}dB`, x - 8, dbToY(db));
    });
    ctx.font = "bold 14px Arial";
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillText("주파수 (Hz)", W / 2, y + h + 28);
    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.translate(x - 60, y + h / 2); // previously -44 → -60 for better spacing
    ctx.rotate(-Math.PI / 2);
    ctx.fillText("청력 역치 (dB HL)", 0, 0);
    ctx.restore();

    // === 데이터 시리즈 그리기 ===
    const drawSeries = (points, color, shape, lineStyle = "solid") => {
      const sorted = [...points].sort((a, b) => a.frequency - b.frequency);
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.5;

      if (lineStyle === "dashed") ctx.setLineDash([6, 4]);
      else ctx.setLineDash([]);

      if (sorted.length > 1 && lineStyle !== "none") {
        ctx.beginPath();
        sorted.forEach((p, i) => {
          const c = getCanvasPt(p.frequency, p.db);
          if (i === 0) ctx.moveTo(c.x, c.y);
          else ctx.lineTo(c.x, c.y);
        });
        ctx.stroke();
      }

      ctx.setLineDash([]);

      sorted.forEach((p) => {
        const c = getCanvasPt(p.frequency, p.db);
        ctx.save();
        ctx.beginPath();
        if (shape === "X") {
          ctx.moveTo(c.x - 6, c.y - 6);
          ctx.lineTo(c.x + 6, c.y + 6);
          ctx.moveTo(c.x + 6, c.y - 6);
          ctx.lineTo(c.x - 6, c.y + 6);
        } else if (shape === "O") {
          ctx.arc(c.x, c.y, 6, 0, 2 * Math.PI);
        } else if (shape === ">") {
          ctx.moveTo(c.x - 4, c.y - 4);
          ctx.lineTo(c.x, c.y);
          ctx.lineTo(c.x - 4, c.y + 4);
        } else if (shape === "<") {
          ctx.moveTo(c.x + 4, c.y - 4);
          ctx.lineTo(c.x, c.y);
          ctx.lineTo(c.x + 4, c.y + 4);
        } else if (shape === "↓") {
          ctx.moveTo(c.x, c.y - 8);
          ctx.lineTo(c.x, c.y + 8);
          ctx.moveTo(c.x - 6, c.y + 2);
          ctx.lineTo(c.x, c.y + 8);
          ctx.lineTo(c.x + 6, c.y + 2);
        }
        ctx.strokeStyle = color;
        ctx.lineWidth = 2.5;
        ctx.stroke();
        ctx.restore();
      });
    };

    drawSeries(data.left.AC, "#1366d6", "X", "solid");
    drawSeries(data.right.AC, "#d61b1b", "O", "solid");
    drawSeries(data.left.BC, "#1366d6", ">", "dashed");
    drawSeries(data.right.BC, "#d61b1b", "<", "dashed");
    drawSeries(data.left.UA, "#1366d6", "↓", "none");
    drawSeries(data.right.UA, "#d61b1b", "↓", "none");
  }, [cssSize, chartRect, freqToX, dbToY, getCanvasPt, data]);

  // 데이터 변경 시 자동 재그리기 (애니메이션 프레임 기반)
  useEffect(() => {
    let frame;
    const render = () => {
      draw();
      frame = requestAnimationFrame(render);
    };
    render();
    return () => cancelAnimationFrame(frame);
  }, [draw]);

  // === 10. 히트 테스트 (포인트 근처 클릭 감지) ===
  const findHit = useCallback((x, y, ear, onlyFreq) => {
    const list = getData(ear, selectedTest);
    let hitIndex = -1;
    list.forEach((p, i) => {
      if (onlyFreq && p.frequency !== onlyFreq) return;
      const { x: px, y: py } = getCanvasPt(p.frequency, p.db);
      const d = Math.hypot(px - x, py - y);
      if (d <= HIT_TOLERANCE_PX) hitIndex = i;
    });
    return hitIndex;
  }, [getData, selectedTest, getCanvasPt]);

  // === 11. 이벤트 핸들러 (useCallback으로 최적화) ===
  
  const onCanvasPointerDown = useCallback((e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const freq = xyToNearestFreq(x);
    const hitIndex = findHit(x, y, selectedEar, freq);
    
    if (hitIndex !== -1) {
      draggingRef.current = { ear: selectedEar, freq };
      e.currentTarget.setPointerCapture(e.pointerId);
    }
  }, [xyToNearestFreq, findHit, selectedEar]);

  const onCanvasPointerUp = useCallback((e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const ear = selectedEar;

    if (draggingRef.current) {
      const freq = draggingRef.current.freq;
      const db = yToNearestDb(y);
      const current = getData(ear, selectedTest);
      const filtered = current.filter(p => p.frequency !== freq);
      updateData(ear, selectedTest, [...filtered, { frequency: freq, db }]);
      draggingRef.current = null;
      e.currentTarget.releasePointerCapture(e.pointerId);
      return;
    }

    const freq = xyToNearestFreq(x);
    const db = yToNearestDb(y);
    const hitIndex = findHit(x, y, ear, freq);
    const current = getData(ear, selectedTest);
    
    if (hitIndex !== -1) {
      updateData(ear, selectedTest, current.filter(p => p.frequency !== freq));
    } else {
      const filtered = current.filter(p => p.frequency !== freq);
      updateData(ear, selectedTest, [...filtered, { frequency: freq, db }]);
    }
  }, [selectedEar, yToNearestDb, xyToNearestFreq, findHit, getData, selectedTest, updateData]);

  const onCanvasPointerMove = useCallback((e) => {
    if (!draggingRef.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const y = e.clientY - rect.top;
    const freq = draggingRef.current.freq;
    const db = yToNearestDb(y);
    const ear = draggingRef.current.ear;
    const current = getData(ear, selectedTest);
    const filtered = current.filter(p => p.frequency !== freq);
    updateData(ear, selectedTest, [...filtered, { frequency: freq, db }]);
  }, [yToNearestDb, getData, selectedTest, updateData]);

  const onCanvasDoubleClick = useCallback((e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const freq = xyToNearestFreq(x);
    const ear = selectedEar;
    const hitIndex = findHit(x, y, ear, freq);
    
    if (hitIndex !== -1) {
      const current = getData(ear, selectedTest);
      updateData(ear, selectedTest, current.filter(p => p.frequency !== freq));
    }
  }, [xyToNearestFreq, selectedEar, findHit, getData, selectedTest, updateData]);

  // === 12. 데이터 관리 함수 ===
  
  const clearEar = useCallback(() => {
    updateData(selectedEar, selectedTest, []);
  }, [selectedEar, selectedTest, updateData]);

  const clearAll = useCallback(() => {
    setData({
      left: { AC: [], BC: [], UA: [] },
      right: { AC: [], BC: [], UA: [] }
    });
  }, []);

  // === 13. 내보내기/불러오기 ===
  
  const exportJSON = useCallback(() => {
    const exportData = {
      leftAC: [...data.left.AC].sort((a, b) => a.frequency - b.frequency),
      rightAC: [...data.right.AC].sort((a, b) => a.frequency - b.frequency),
      leftBC: [...data.left.BC].sort((a, b) => a.frequency - b.frequency),
      rightBC: [...data.right.BC].sort((a, b) => a.frequency - b.frequency),
      leftUA: [...data.left.UA].sort((a, b) => a.frequency - b.frequency),
      rightUA: [...data.right.UA].sort((a, b) => a.frequency - b.frequency),
      timestamp: new Date().toISOString(),
    };
    const blob = new Blob([JSON.stringify(exportData, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `audiogram_${new Date()
      .toISOString()
      .slice(0, 19)
      .replaceAll(":", "-")}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }, [data]);

  const exportPNG = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    
    ctx.save();
    ctx.font = "bold 18px Arial";
    ctx.textAlign = "right";
    ctx.fillStyle = "#333";
    const nowStr = new Date().toISOString().slice(0, 10);
    const infoText = `이름: 홍길동 | 생년월일: 860101 | 검사일: ${nowStr}`;
    ctx.fillText(infoText, canvas.width / (window.devicePixelRatio || 1) - 16, 32);
    ctx.restore();
    
    const a = document.createElement("a");
    a.href = canvas.toDataURL("image/png");
    a.download = `audiogram_${new Date()
      .toISOString()
      .slice(0, 19)
      .replaceAll(":", "-")}.png`;
    a.click();
    draw();
  }, [draw]);

  const exportPDF = useCallback(async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    
    const canvasImg = canvas.toDataURL("image/png");
    const pdf = new jsPDF({ orientation: "landscape" });
    const imgProps = pdf.getImageProperties(canvasImg);
    const pdfWidth = pdf.internal.pageSize.getWidth();
    const pdfHeight = (imgProps.height * pdfWidth) / imgProps.width;
    
    pdf.addImage(canvasImg, "PNG", 0, 0, pdfWidth, pdfHeight);
    pdf.setFontSize(12);
    pdf.text(
      "이름: 홍길동 | 생년월일: 860101 | 검사일: " + new Date().toISOString().slice(0, 10),
      10,
      10
    );
    pdf.save(`청력도_${new Date().toISOString().slice(0, 10)}.pdf`);
  }, []);

  // 시스템 인쇄/프린트 다이얼로그 내보내기
  const exportPrint = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const dataUrl = canvas.toDataURL("image/png");

    // 인쇄용 이미지 생성
    const img = document.createElement("img");
    img.src = dataUrl;
    img.style.position = "fixed";
    img.style.top = "0";
    img.style.left = "0";
    img.style.width = "100vw";
    img.style.height = "100vh";
    img.style.objectFit = "contain";
    img.style.background = "white";
    img.style.zIndex = "9999";
    img.style.display = "none"; // 처음에는 숨김

    document.body.appendChild(img);

    img.onload = () => {
      img.style.display = "block";
      setTimeout(() => {
        window.print();
      }, 300); // 렌더링 후 인쇄
    };

    window.onafterprint = () => {
      if (img && img.parentNode) {
        img.remove();
      }
      window.onafterprint = null;
    };
  }, []);

  const onImportJSON = useCallback(async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const txt = await file.text();
      const parsed = JSON.parse(txt);
      setData({
        left: {
          AC: parsed.leftAC || [],
          BC: parsed.leftBC || [],
          UA: parsed.leftUA || []
        },
        right: {
          AC: parsed.rightAC || [],
          BC: parsed.rightBC || [],
          UA: parsed.rightUA || []
        }
      });
    } catch (err) {
      alert("JSON 파일 형식이 올바르지 않습니다.");
    } finally {
      e.target.value = "";
    }
  }, []);

  // === 14. JSX 렌더링 ===
  return (
    <div className="p-6 bg-gray-50 min-h-screen">
      <div className="mx-auto max-w-6xl bg-white rounded-2xl shadow p-6">
        <h1 className="text-2xl font-bold text-gray-800 mb-4">
          청력도 입력 시스템
        </h1>

        {/* 귀/검사 종류 선택 및 상단 버튼 */}
        <div className="mb-4 flex flex-wrap gap-3 items-center">
          <div className="flex gap-2">
            <button
              onClick={() => setSelectedEar("left")}
              className={`px-4 py-2 rounded-lg font-semibold border ${
                selectedEar === "left"
                  ? "bg-blue-600 text-white border-blue-700"
                  : "bg-gray-100 text-gray-700 border-gray-200"
              }`}
            >
              왼쪽 귀
            </button>
            <button
              onClick={() => setSelectedEar("right")}
              className={`px-4 py-2 rounded-lg font-semibold border ${
                selectedEar === "right"
                  ? "bg-red-600 text-white border-red-700"
                  : "bg-gray-100 text-gray-700 border-gray-200"
              }`}
            >
              오른쪽 귀
            </button>
          </div>
          <div className="flex gap-2 ml-4">
            <button
              onClick={() => setSelectedTest("AC")}
              className={`px-4 py-2 rounded-lg font-semibold border ${
                selectedTest === "AC"
                  ? "bg-blue-100 text-blue-700 border-blue-400"
                  : "bg-gray-100 text-gray-700 border-gray-200"
              }`}
            >
              기도(AC)
            </button>
            <button
              onClick={() => setSelectedTest("BC")}
              className={`px-4 py-2 rounded-lg font-semibold border ${
                selectedTest === "BC"
                  ? "bg-yellow-100 text-yellow-700 border-yellow-400"
                  : "bg-gray-100 text-gray-700 border-gray-200"
              }`}
            >
              골도(BC)
            </button>
            <button
              onClick={() => setSelectedTest("UA")}
              className={`px-4 py-2 rounded-lg font-semibold border ${
                selectedTest === "UA"
                  ? "bg-gray-200 text-gray-900 border-gray-400"
                  : "bg-gray-100 text-gray-700 border-gray-200"
              }`}
            >
              무응답(UA)
            </button>
          </div>

          {/* 유틸리티 버튼들 */}
          <div className="flex gap-2 ml-auto">
            <button
              onClick={clearEar}
              className="px-3 py-2 bg-yellow-500 hover:bg-yellow-600 text-white rounded-lg font-semibold"
            >
              선택 지우기
            </button>
            <button
              onClick={clearAll}
              className="px-3 py-2 bg-orange-500 hover:bg-orange-600 text-white rounded-lg font-semibold"
            >
              전체 지우기
            </button>
            <button
              onClick={exportJSON}
              className="px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-semibold"
            >
              JSON
            </button>
            <button
              onClick={exportPNG}
              className="px-3 py-2 bg-green-600 hover:bg-green-700 text-white rounded-lg font-semibold"
            >
              PNG
            </button>
            <button
              onClick={exportPDF}
              className="px-3 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg font-semibold"
            >
              PDF
            </button>
            <button
              onClick={exportPrint}
              className="px-3 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-lg font-semibold"
            >
              인쇄 / PDF 출력
            </button>
            <label className="px-3 py-2 bg-gray-800 hover:bg-black text-white rounded-lg font-semibold cursor-pointer">
              불러오기
              <input
                type="file"
                accept="application/json"
                onChange={onImportJSON}
                className="hidden"
              />
            </label>
          </div>
        </div>

        {/* 사용 설명 */}
        <div className="mb-4 p-3 bg-blue-50 border border-blue-200 rounded-lg text-sm text-gray-700">
          <p>
            <strong>사용법:</strong> 그래프를 클릭하여 청력 역치를 입력하세요.<br />
            <span className="font-semibold">귀 선택</span> 및 <span className="font-semibold">검사 종류(기도/골도/무응답)</span>를 먼저 선택하세요.<br />
            <span className="font-semibold">AC=실선(X/O), BC=점선(&gt;/&lt;), UA=화살표(↓)</span>로 표시됩니다.<br />
            점을 다시 클릭하면 삭제, 드래그하면 값 조정이 가능합니다.
          </p>
        </div>

        {/* 캔버스 영역 */}
        <div ref={wrapRef} className="w-full border border-gray-300 rounded-lg">
          <canvas
            ref={canvasRef}
            className="block w-full h-auto touch-none cursor-crosshair bg-white"
            onPointerDown={onCanvasPointerDown}
            onPointerMove={onCanvasPointerMove}
            onPointerUp={onCanvasPointerUp}
            onDoubleClick={onCanvasDoubleClick}
          />
        </div>

        {/* 데이터 표시 테이블 */}
        <div className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-4">
          <EarTable
            title="왼쪽 귀 데이터"
            color="blue"
            ac={data.left.AC}
            bc={data.left.BC}
            ua={data.left.UA}
          />
          <EarTable
            title="오른쪽 귀 데이터"
            color="red"
            ac={data.right.AC}
            bc={data.right.BC}
            ua={data.right.UA}
          />
        </div>
      </div>
    </div>
  );
}

// === 15. 보조 컴포넌트: 각 귀별 데이터 표시용 ===
function EarTable({ title, color, ac, bc, ua }) {
  const accent =
    color === "blue" ? "text-blue-700 bg-blue-50" : "text-red-700 bg-red-50";
  const sortedAC = [...ac].sort((a, b) => a.frequency - b.frequency);
  const sortedBC = [...bc].sort((a, b) => a.frequency - b.frequency);
  const sortedUA = [...ua].sort((a, b) => a.frequency - b.frequency);
  
  return (
    <div>
      <h3 className={`font-bold ${accent.split(" ")[0]} mb-2`}>{title}</h3>
      <div className={`${accent} p-3 rounded max-h-48 overflow-y-auto text-sm`}>
        {sortedAC.length === 0 && sortedBC.length === 0 && sortedUA.length === 0 ? (
          <p className="text-gray-500">데이터 없음</p>
        ) : (
          <ul className="space-y-1">
            {sortedAC.map((p, i) => (
              <li key={`ac-${p.frequency}-${i}`}>기도(AC) {p.frequency}Hz: {p.db}dB</li>
            ))}
            {sortedBC.map((p, i) => (
              <li key={`bc-${p.frequency}-${i}`}>골도(BC) {p.frequency}Hz: {p.db}dB</li>
            ))}
            {sortedUA.map((p, i) => (
              <li key={`ua-${p.frequency}-${i}`}>무응답(UA) {p.frequency}Hz: {p.db}dB</li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}