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

import React, { useEffect, useMemo, useRef, useState } from "react";

// === 1. 주파수 및 데시벨 기본 값 설정 ===
const FREQS = [125, 250, 500, 1000, 2000, 4000, 8000];
const DBS = [-10, -5, 0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80, 85, 90, 95, 100, 105, 110, 115, 120];

// === 타입 정의 (설명용, 타입스크립트와 유사한 주석) ===
// Freq: 주파수 값, Db: 데시벨 값
// Point: 각 귀별로 저장되는 { frequency, db } 구조
// Ear: 왼쪽(left) / 오른쪽(right) 구분
/**
 * Freq: number (Hz)
 * Db: number (dB)
 * Point: { frequency: Freq, db: Db }
 * Ear: "left" | "right"
 */

// === 캔버스 내부 여백 설정 (좌표 그릴 때 기준선 확보용) ===
const padding = { top: 40, right: 40, bottom: 64, left: 80 };

// === 클릭 인식 허용 오차 (픽셀 단위) ===
const HIT_TOLERANCE_PX = 12;

export default function AudiogramInput() {
  // === 2. 상태 관리 (각 귀별 데이터 및 현재 선택 귀/검사 종류) ===
  // AC: 기도, BC: 골도, UA: 무응답
  const [leftAC, setLeftAC] = useState([]);
  const [rightAC, setRightAC] = useState([]);
  const [leftBC, setLeftBC] = useState([]);
  const [rightBC, setRightBC] = useState([]);
  const [leftUA, setLeftUA] = useState([]);
  const [rightUA, setRightUA] = useState([]);
  const [selectedEar, setSelectedEar] = useState("left"); // "left" | "right"
  const [selectedTest, setSelectedTest] = useState("AC"); // "AC" | "BC" | "UA"

  // === 캔버스 및 크기 관리 ===
  const wrapRef = useRef(null);   // 부모 div 레퍼런스
  const canvasRef = useRef(null); // 캔버스 DOM 레퍼런스
  // 더 작은 기본 크기 (타이트 레이아웃)
  // 더 컴팩트하게: Noah 스타일로 외곽 마진 축소
  const [cssSize, setCssSize] = useState({ width: 560, height: 420 }); // 캔버스 크기 상태

  // === 드래그 상태 저장 (현재 드래그 중인 포인트 및 귀) ===
  const draggingRef = useRef(null);

  // === 로그 스케일 변환 (주파수 축의 비선형 간격 보정용) ===
  const freqPos01 = useMemo(() => {
    const minL = Math.log10(FREQS[0]);
    const maxL = Math.log10(FREQS[FREQS.length - 1]);
    const to01 = (f) => (Math.log10(f) - minL) / (maxL - minL);
    return FREQS.map((f) => to01(f));
  }, []);

  // === 차트 영역 계산 (NOAH 스타일: 상하/좌우 마진 조정, 내부 박스 비율 개선) ===
  const chartRect = useMemo(() => {
    const innerW = cssSize.width - padding.left - padding.right;
    const innerH = cssSize.height - padding.top - padding.bottom;
    // 더 꽉 차게: 내부 박스 비율 확대 및 살짝 위로 이동
    const side = Math.min(innerW, innerH) * 0.9; // expand internal box within canvas
    const x = padding.left + (innerW - side) / 2;
    const y = padding.top + (innerH - side) / 2 - 10; // slight upward shift
    return { x, y, w: side, h: side };
  }, [cssSize]);

  // === 주파수(f)와 데시벨(db)을 실제 캔버스 좌표로 변환 ===
  // 좌우/상하 2% 마진으로 살짝 여유 있게 (이전 버전처럼)
  const freqToX = (f) => {
    const index = FREQS.indexOf(f);
    const t = index / (FREQS.length - 1);
    const marginRatio = 0.02; // 여백 소폭 증가
    return chartRect.x + (marginRatio + t * (1 - 2 * marginRatio)) * chartRect.w;
  };
  const dbToY = (db) => {
    const index = DBS.indexOf(db);
    const t = index / (DBS.length - 1);
    const marginRatio = 0.02; // 여백 소폭 증가
    return chartRect.y + (marginRatio + t * (1 - 2 * marginRatio)) * chartRect.h;
  };

  // === 좌표에서 가장 가까운 주파수 찾기 ===
  const xyToNearestFreq = (x) => {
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
  };

  // === Y좌표를 가장 가까운 데시벨로 변환 ===
  const yToNearestDb = (y) => {
    const t = (y - chartRect.y) / chartRect.h;
    const idx = Math.round(t * (DBS.length - 1));
    const c = Math.max(0, Math.min(DBS.length - 1, idx));
    return DBS[c];
  };

  // === 해당 주파수·데시벨을 캔버스 좌표로 반환 ===
  const getCanvasPt = (f, db) => ({ x: freqToX(f), y: dbToY(db) });

  // === 리사이즈 감지 (부모 div 크기에 따라 캔버스 자동 리사이징) ===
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

  // === HiDPI (고해상도) 디스플레이 대응 ===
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
    draw();
  }, [cssSize]);

  // === 데이터가 변경될 때마다 캔버스 다시 그리기 ===
  useEffect(() => {
    draw();
  }, [leftAC, rightAC, leftBC, rightBC, leftUA, rightUA]);

  // === 메인 캔버스 그리기 함수 ===
  const draw = () => {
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

    // === 그리드 선 (NOAH 스타일: 얇고 밝은 선, 간격 개선) ===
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
      if (db % 10 !== 0) { // 5dB minor line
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
    // --- x축 숫자 레이블 ---
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    FREQS.forEach((f) => {
      ctx.fillText(`${f}Hz`, freqToX(f), y + h + 4); // 숫자와 라인 거의 붙게
    });
    // --- y축 숫자 레이블 ---
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    DBS.forEach((db) => {
      if (db % 10 === 0) ctx.fillText(`${db}dB`, x - 8, dbToY(db)); // 숫자와 라인 거의 붙게
    });
    // --- 한글 축 라벨: 숫자와 밀착 정렬 ---
    ctx.font = "bold 14px Arial";
    // x축 한글 라벨: 숫자와 거의 붙게
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillText("주파수 (Hz)", W / 2, y + h + 28); // x축 숫자 바로 아래
    // y축 한글 라벨: 숫자와 거의 붙게
    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.translate(x - 44, y + h / 2); // y축 숫자 바로 왼쪽
    ctx.rotate(-Math.PI / 2);
    ctx.fillText("청력 역치 (dB HL)", 0, 0);
    ctx.restore();

    // === 데이터 시리즈 그리기 ===
    // drawSeries(data, color, shape, lineStyle)
    const drawSeries = (data, color, shape, lineStyle = "solid", options = {}) => {
      const sorted = [...data].sort((a, b) => a.frequency - b.frequency);
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.5;

      // 선 스타일 지정
      if (lineStyle === "dashed") ctx.setLineDash([6, 4]);
      else ctx.setLineDash([]);

      // UA(무응답)는 선 없이 심볼만
      if (sorted.length > 1 && lineStyle !== "none") {
        ctx.beginPath();
        sorted.forEach((p, i) => {
          const c = getCanvasPt(p.frequency, p.db);
          if (i === 0) ctx.moveTo(c.x, c.y);
          else ctx.lineTo(c.x, c.y);
        });
        ctx.stroke();
      }

      // reset to solid for symbols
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

    // AC: 실선, BC: 점선, UA: 심볼만(화살표)
    drawSeries(leftAC, "#1366d6", "X", "solid");
    drawSeries(rightAC, "#d61b1b", "O", "solid");
    drawSeries(leftBC, "#1366d6", ">", "dashed");
    drawSeries(rightBC, "#d61b1b", "<", "dashed");
    drawSeries(leftUA, "#1366d6", "↓", "none");
    drawSeries(rightUA, "#d61b1b", "↓", "none");
  };

  // --- 이하 이벤트, 유틸리티 및 렌더링 부분 이어짐 ---
    // === 5. 포인트 근처 클릭 감지 (히트 테스트) ===
  // 사용자가 클릭한 좌표 주변에 기존 포인트가 있는지 확인
  const findHit = (x, y, ear, onlyFreq) => {
    // 검사 종류별로 데이터 집합 선택
    let list = [];
    if (ear === "left") {
      if (selectedTest === "AC") list = leftAC;
      else if (selectedTest === "BC") list = leftBC;
      else if (selectedTest === "UA") list = leftUA;
    } else {
      if (selectedTest === "AC") list = rightAC;
      else if (selectedTest === "BC") list = rightBC;
      else if (selectedTest === "UA") list = rightUA;
    }
    let hitIndex = -1;
    list.forEach((p, i) => {
      if (onlyFreq && p.frequency !== onlyFreq) return;
      const { x: px, y: py } = getCanvasPt(p.frequency, p.db);
      const d = Math.hypot(px - x, py - y);
      if (d <= HIT_TOLERANCE_PX) hitIndex = i;
    });
    return hitIndex;
  };

  // === 6. 마우스/터치 이벤트 핸들러 ===

  // ▶ 클릭(포인터 다운): 기존 포인트 클릭 → 드래그 시작 / 빈 곳 → 신규 추가
  const onCanvasPointerDown = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const freq = xyToNearestFreq(x);

    // 기존 포인트를 클릭했는지 확인
    const hitIndex = findHit(x, y, selectedEar, freq);
    if (hitIndex !== -1) {
      draggingRef.current = { ear: selectedEar, freq };
      e.currentTarget.setPointerCapture(e.pointerId);
    }
  };

  // ▶ 포인터 업: 드래그 종료 / 포인트 추가·삭제 토글
  const onCanvasPointerUp = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const ear = selectedEar;

    // 드래그 중이었다면 이동 종료
    if (draggingRef.current) {
      const freq = draggingRef.current.freq;
      const db = yToNearestDb(y);
      updatePoint(ear, { frequency: freq, db });
      draggingRef.current = null;
      e.currentTarget.releasePointerCapture(e.pointerId);
      return;
    }

    // 클릭만 한 경우: 포인트 추가/삭제 토글
    const freq = xyToNearestFreq(x);
    const db = yToNearestDb(y);
    const hitIndex = findHit(x, y, ear, freq);
    if (hitIndex !== -1) {
      removePoint(ear, freq);
    } else {
      updatePoint(ear, { frequency: freq, db });
    }
  };

  // ▶ 포인터 이동: 드래그 중인 포인트를 따라다니도록 실시간 업데이트
  const onCanvasPointerMove = (e) => {
    if (!draggingRef.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const freq = draggingRef.current.freq;
    const db = yToNearestDb(y);
    updatePoint(draggingRef.current.ear, { frequency: freq, db }, true);
  };

  // ▶ 더블클릭: 해당 지점의 포인트 삭제
  const onCanvasDoubleClick = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const freq = xyToNearestFreq(x);
    const ear = selectedEar;
    const hitIndex = findHit(x, y, ear, freq);
    if (hitIndex !== -1) {
      removePoint(ear, freq);
    }
  };

  // === 7. 데이터 업데이트 / 삭제 유틸리티 ===
  // 검사 종류별 데이터 업데이트
  const updatePoint = (ear, pt, silent = false) => {
    let setter, current;
    if (ear === "left") {
      if (selectedTest === "AC") {
        setter = setLeftAC;
        current = leftAC;
      } else if (selectedTest === "BC") {
        setter = setLeftBC;
        current = leftBC;
      } else if (selectedTest === "UA") {
        setter = setLeftUA;
        current = leftUA;
      }
    } else {
      if (selectedTest === "AC") {
        setter = setRightAC;
        current = rightAC;
      } else if (selectedTest === "BC") {
        setter = setRightBC;
        current = rightBC;
      } else if (selectedTest === "UA") {
        setter = setRightUA;
        current = rightUA;
      }
    }
    const filtered = current.filter((p) => p.frequency !== pt.frequency);
    setter([...filtered, pt]);
    if (!silent) draw();
  };

  const removePoint = (ear, freq) => {
    let setter, current;
    if (ear === "left") {
      if (selectedTest === "AC") {
        setter = setLeftAC;
        current = leftAC;
      } else if (selectedTest === "BC") {
        setter = setLeftBC;
        current = leftBC;
      } else if (selectedTest === "UA") {
        setter = setLeftUA;
        current = leftUA;
      }
    } else {
      if (selectedTest === "AC") {
        setter = setRightAC;
        current = rightAC;
      } else if (selectedTest === "BC") {
        setter = setRightBC;
        current = rightBC;
      } else if (selectedTest === "UA") {
        setter = setRightUA;
        current = rightUA;
      }
    }
    setter(current.filter((p) => p.frequency !== freq));
  };

  const clearEar = () => {
    if (selectedEar === "left") {
      if (selectedTest === "AC") setLeftAC([]);
      else if (selectedTest === "BC") setLeftBC([]);
      else if (selectedTest === "UA") setLeftUA([]);
    } else {
      if (selectedTest === "AC") setRightAC([]);
      else if (selectedTest === "BC") setRightBC([]);
      else if (selectedTest === "UA") setRightUA([]);
    }
  };

  const clearAll = () => {
    setLeftAC([]); setRightAC([]);
    setLeftBC([]); setRightBC([]);
    setLeftUA([]); setRightUA([]);
  };

  // === 8. 데이터 내보내기/불러오기 ===

  // ▶ JSON 내보내기: 모든 데이터 세트 저장
  const exportJSON = () => {
    const data = {
      leftAC: [...leftAC].sort((a, b) => a.frequency - b.frequency),
      rightAC: [...rightAC].sort((a, b) => a.frequency - b.frequency),
      leftBC: [...leftBC].sort((a, b) => a.frequency - b.frequency),
      rightBC: [...rightBC].sort((a, b) => a.frequency - b.frequency),
      leftUA: [...leftUA].sort((a, b) => a.frequency - b.frequency),
      rightUA: [...rightUA].sort((a, b) => a.frequency - b.frequency),
      timestamp: new Date().toISOString(),
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], {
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
  };

  // ▶ PNG 이미지 내보내기: 현재 캔버스를 이미지 파일로 저장 (상단 정보 포함)
  const exportPNG = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    // 임시로 상단에 정보 텍스트 표시
    ctx.save();
    ctx.font = "bold 18px Arial";
    ctx.textAlign = "right";
    ctx.fillStyle = "#333";
    const nowStr = new Date().toISOString().slice(0, 10);
    const infoText = `이름: 홍길동 | 생년월일: 860101 | 검사일: ${nowStr}`;
    ctx.fillText(infoText, canvas.width / (window.devicePixelRatio || 1) - 16, 32);
    ctx.restore();
    // 다운로드
    const a = document.createElement("a");
    a.href = canvas.toDataURL("image/png");
    a.download = `audiogram_${new Date()
      .toISOString()
      .slice(0, 19)
      .replaceAll(":", "-")}.png`;
    a.click();
    draw(); // 정보텍스트 제거(캔버스 리렌더)
  };

  // ▶ PDF 내보내기: 현재 캔버스를 PDF 파일로 저장 (상단 정보 포함)
  const exportPDF = () => {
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
    const dataURL = canvas.toDataURL("image/png");
    const printWindow = window.open("", "_blank");
    printWindow.document.write(`
      <html>
        <head>
          <title>청력도 PDF 내보내기</title>
          <style>
            body {
              margin: 0;
              display: flex;
              justify-content: center;
              align-items: center;
              min-height: 100vh;
              background: white;
            }
            img {
              max-width: 100%;
              height: auto;
            }
            @media print {
              img { width: 100%; page-break-inside: avoid; }
            }
          </style>
        </head>
        <body>
          <img src="${dataURL}" onload="window.print();" />
        </body>
      </html>
    `);
    printWindow.document.close();
    draw(); // 정보텍스트 제거(캔버스 리렌더)
  };

  // ▶ JSON 파일 불러오기: 이전에 저장한 청력도 불러오기 (모든 데이터 세트)
  const onImportJSON = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const txt = await file.text();
      const parsed = JSON.parse(txt);
      if (parsed.leftAC) setLeftAC(parsed.leftAC);
      if (parsed.rightAC) setRightAC(parsed.rightAC);
      if (parsed.leftBC) setLeftBC(parsed.leftBC);
      if (parsed.rightBC) setRightBC(parsed.rightBC);
      if (parsed.leftUA) setLeftUA(parsed.leftUA);
      if (parsed.rightUA) setRightUA(parsed.rightUA);
    } catch (err) {
      alert("JSON 파일 형식이 올바르지 않습니다.");
    } finally {
      e.target.value = "";
    }
  };

  // === 9. JSX 렌더링 ===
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
              선택 데이터 지우기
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
              JSON 내보내기
            </button>
            <button
              onClick={exportPNG}
              className="px-3 py-2 bg-green-600 hover:bg-green-700 text-white rounded-lg font-semibold"
            >
              PNG 저장
            </button>
            <button
              onClick={exportPDF}
              className="px-3 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg font-semibold"
            >
              PDF 내보내기
            </button>
            <label className="px-3 py-2 bg-gray-800 hover:bg-black text-white rounded-lg font-semibold cursor-pointer">
              JSON 불러오기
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
            ac={leftAC}
            bc={leftBC}
            ua={leftUA}
          />
          <EarTable
            title="오른쪽 귀 데이터"
            color="red"
            ac={rightAC}
            bc={rightBC}
            ua={rightUA}
          />
        </div>
      </div>
    </div>
  );
}

// === 보조 컴포넌트: 각 귀별 데이터 표시용 ===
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