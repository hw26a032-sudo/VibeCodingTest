/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import { GameStats, Weapon, HighScore, HitEffect } from './types';
import { GameCanvas, GameCanvasHandle } from './components/GameCanvas';
import { audio } from './components/AudioEngine';
import { 
  Target, 
  Volume2, 
  VolumeX, 
  RotateCcw, 
  Play, 
  Pause, 
  Skull, 
  ShieldAlert, 
  Crosshair, 
  Zap, 
  Sparkles,
  HelpCircle,
  Eye
} from 'lucide-react';

const INITIAL_STATS: GameStats = {
  score: 0,
  kills: 0,
  headshots: 0,
  wave: 1,
  health: 100,
  maxHealth: 100,
  combo: 0,
  maxCombo: 0,
  totalShots: 0,
  hits: 0,
};

const TACTICAL_WEAPON: Weapon = {
  name: 'MK-15 COBALT SILENCER',
  level: 1,
  ammo: 5,
  maxAmmo: 5,
  damage: 50,
  reloadTime: 1400, // 1.4 seconds
  recoil: 0.08,    // screen kickback force
  zoomLevel: 5.5,   // sniper FOV scale
  fireRate: 800,    // 0.8s between cycles
};

const WEAPONS_CATALOG: Weapon[] = [
  {
    name: 'MK-15 COBALT SILENCER',
    level: 1,
    ammo: 5,
    maxAmmo: 5,
    damage: 50,
    reloadTime: 1400,
    recoil: 0.08,
    zoomLevel: 5.5,
    fireRate: 800,
  },
  {
    name: 'MK-18 PLASMA EDGE',
    level: 2,
    ammo: 6,
    maxAmmo: 6,
    damage: 80,
    reloadTime: 1200,
    recoil: 0.07,
    zoomLevel: 6.0,
    fireRate: 650,
  },
  {
    name: 'VORTEX NEON REAPER',
    level: 3,
    ammo: 7,
    maxAmmo: 7,
    damage: 130,
    reloadTime: 1000,
    recoil: 0.06,
    zoomLevel: 6.5,
    fireRate: 500,
  },
  {
    name: 'HYPERION QUANTUM EYE',
    level: 4,
    ammo: 8,
    maxAmmo: 8,
    damage: 190,
    reloadTime: 800,
    recoil: 0.05,
    zoomLevel: 7.0,
    fireRate: 350,
  },
  {
    name: 'CHRONOS OBLIVION BEAM',
    level: 5,
    ammo: 10,
    maxAmmo: 10,
    damage: 300,
    reloadTime: 600,
    recoil: 0.03,
    zoomLevel: 8.0,
    fireRate: 200,
  }
];

const getKillsThresholdForLevel = (level: number) => {
  switch (level) {
    case 1: return 4;
    case 2: return 10;
    case 3: return 22;
    case 4: return 40;
    default: return 0;
  }
};

const getPrevKillsThresholdForLevel = (level: number) => {
  switch (level) {
    case 1: return 0;
    case 2: return 4;
    case 3: return 10;
    case 4: return 22;
    default: return 40;
  }
};

export default function App() {
  const [gameState, setGameState] = useState<'START' | 'PLAYING' | 'PAUSED' | 'GAMEOVER'>('START');
  const [stats, setStats] = useState<GameStats>({ ...INITIAL_STATS });
  const [weapon, setWeapon] = useState<Weapon>({ ...TACTICAL_WEAPON });
  const [isZoomed, setIsZoomed] = useState<boolean>(false);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [highScores, setHighScores] = useState<HighScore[]>([]);
  const [hitEffects, setHitEffects] = useState<HitEffect[]>([]);
  const [isReloading, setIsReloading] = useState<boolean>(false);
  const [lastFiredTime, setLastFiredTime] = useState<number>(0);
  const [showTutorial, setShowTutorial] = useState<boolean>(false);
  const [upgradeBanner, setUpgradeBanner] = useState<{ show: boolean; name: string; level: number }>({
    show: false,
    name: '',
    level: 1
  });

  const canvasRef = useRef<GameCanvasHandle>(null);
  const audioInitializedRef = useRef<boolean>(false);

  // Load high scores from localStorage on mount
  useEffect(() => {
    try {
      const stored = localStorage.getItem('headshot_highscores');
      if (stored) {
        setHighScores(JSON.parse(stored));
      } else {
        // Mock starter entries for aesthetic context
        const initial: HighScore[] = [
          { score: 12500, wave: 8, headshots: 32, date: '2026-06-15' },
          { score: 6800, wave: 5, headshots: 14, date: '2026-06-14' },
          { score: 3200, wave: 3, headshots: 6, date: '2026-06-12' },
        ];
        localStorage.setItem('headshot_highscores', JSON.stringify(initial));
        setHighScores(initial);
      }
    } catch (e) {
      console.warn("Storage unreachable", e);
    }
  }, []);

  // Save new highscore if game ends
  useEffect(() => {
    if (gameState === 'GAMEOVER') {
      audio.stopBGM();
      audio.playGameOver();
      
      const newScore: HighScore = {
        score: stats.score,
        wave: stats.wave,
        headshots: stats.headshots,
        date: new Date().toISOString().split('T')[0],
      };

      const updated = [...highScores, newScore]
        .sort((a, b) => b.score - a.score)
        .slice(0, 5); // top 5 only

      setHighScores(updated);
      try {
        localStorage.setItem('headshot_highscores', JSON.stringify(updated));
      } catch (e) {
        console.warn("Could not write score", e);
      }
    }
  }, [gameState]);

  // Check for critical base collapse
  useEffect(() => {
    if (stats.health <= 0 && gameState === 'PLAYING') {
      setGameState('GAMEOVER');
    }
  }, [stats.health, gameState]);

  // Monitor Kills count to trigger sniper weapon levels auto-upgrade
  useEffect(() => {
    if (gameState !== 'PLAYING') return;

    let targetLevel = 1;
    if (stats.kills >= 40) {
      targetLevel = 5;
    } else if (stats.kills >= 22) {
      targetLevel = 4;
    } else if (stats.kills >= 10) {
      targetLevel = 3;
    } else if (stats.kills >= 4) {
      targetLevel = 2;
    }

    if (targetLevel > weapon.level) {
      const nextWep = WEAPONS_CATALOG[targetLevel - 1];
      setWeapon({
        ...nextWep,
        ammo: nextWep.maxAmmo, // Instant full ammo charge bonus on level up!
      });
      
      audio.playWaveStart(); // level up alert audio
      
      setUpgradeBanner({
        show: true,
        name: nextWep.name,
        level: nextWep.level
      });

      // Clear alert banner after 2.5 seconds
      const timer = setTimeout(() => {
        setUpgradeBanner(prev => ({ ...prev, show: false }));
      }, 2500);

      return () => clearTimeout(timer);
    }
  }, [stats.kills, gameState, weapon.level]);

  // Audio system context resume bounds trigger
  const initializeAudio = () => {
    if (!audioInitializedRef.current) {
      audio.init();
      audioInitializedRef.current = true;
    }
  };

  const handleStartMission = () => {
    initializeAudio();
    audio.playReload();
    setStats({ ...INITIAL_STATS });
    setWeapon({ ...TACTICAL_WEAPON, ammo: TACTICAL_WEAPON.maxAmmo });
    setIsZoomed(false);
    setIsReloading(false);
    setHitEffects([]);
    
    // Smooth timer initialization to start rendering and spawning sequence
    setGameState('PLAYING');
    
    setTimeout(() => {
      audio.startBGM();
      canvasRef.current?.triggerWaveStart(1);
    }, 100);
  };

  const handleResumeMission = () => {
    initializeAudio();
    setGameState('PLAYING');
    audio.startBGM();
  };

  const handlePauseMission = () => {
    setGameState('PAUSED');
    audio.stopBGM();
  };

  const handleAbortMission = () => {
    setGameState('START');
    audio.stopBGM();
    setIsZoomed(false);
  };

  const toggleMute = () => {
    initializeAudio();
    const nextMute = audio.toggleMute();
    setIsMuted(nextMute);
  };

  // Weapon core hotkeys routing
  const handleTriggerShoot = (e: React.MouseEvent | React.TouchEvent) => {
    // Prevent default zoom reactions or layout shifts on cellular taps
    e.preventDefault();
    initializeAudio();

    if (gameState !== 'PLAYING') return;

    const now = Date.now();
    if (now - lastFiredTime < weapon.fireRate) {
      // Still cycling bolt actions
      return;
    }

    if (isReloading) return;

    if (weapon.ammo <= 0) {
      audio.playEmpty();
      handleTriggerReload();
      return;
    }

    // Call 3D shooting physics Raycast
    canvasRef.current?.fire();
    setLastFiredTime(now);
  };

  const handleTriggerReload = () => {
    initializeAudio();
    if (gameState !== 'PLAYING' || isReloading || weapon.ammo === weapon.maxAmmo) return;
    setIsReloading(true);
    canvasRef.current?.reload();
  };

  const handleToggleZoom = (e: React.MouseEvent) => {
    e.preventDefault();
    initializeAudio();
    if (gameState !== 'PLAYING') return;
    setIsZoomed(prev => !prev);
    audio.playReload(); // mechanical scope lens shift sound
  };

  // Keyboard controls listener
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if (gameState === 'PLAYING') {
        if (key === 'r') {
          handleTriggerReload();
        } else if (key === ' ' || key === 'shift') {
          e.preventDefault();
          setIsZoomed(prev => !prev);
          audio.playReload();
        } else if (key === 'escape') {
          handlePauseMission();
        }
      } else if (gameState === 'PAUSED' && key === 'escape') {
        handleResumeMission();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [gameState, isReloading, weapon.ammo]);

  // Floaty floating overlay text animations cleanup step
  const handleAddHitEffect = (text: string, isHeadshot: boolean, x: number, y: number) => {
    const id = Date.now() + Math.random();
    setHitEffects(prev => [...prev, { id, text, isHeadshot, x, y }]);
    
    // Auto purge effect from registry after fade life cycle finishes
    setTimeout(() => {
      setHitEffects(prev => prev.filter(fx => fx.id !== id));
    }, 1000);
  };

  // Sync state update triggered by 3D Engine shots callback
  const handleWeaponFiredCallback = () => {
    setWeapon(prev => ({ ...prev, ammo: Math.max(0, prev.ammo - 1) }));
    setStats(prev => ({ ...prev, totalShots: prev.totalShots + 1 }));
  };

  const handleReloadCompleteCallback = () => {
    setWeapon(prev => ({ ...prev, ammo: prev.maxAmmo }));
    setIsReloading(false);
  };

  return (
    <div className="relative w-full h-screen bg-[#03060f] text-gray-200 font-sans overflow-hidden select-none flex flex-col justify-between">
      
      {/* 1. TOP STATS NAVBAR (Constant tactical status) */}
      <header className="absolute top-0 left-0 right-0 z-10 p-4 bg-gradient-to-b from-[#03060fd5] to-transparent pointer-events-none flex items-center justify-between">
        
        {/* Left Side: Wave Details & Global Score */}
        <div className="flex gap-4 items-center">
          <div className="bg-black/50 border border-cyan-500/30 backdrop-blur-md px-4 py-2 rounded flex items-center gap-3">
            <span className="font-mono text-cyan-400 text-xs tracking-widest font-bold">WAVE</span>
            <span className="text-2xl font-black text-white font-mono tracking-wider">{stats.wave}</span>
          </div>
          
          <div className="bg-black/50 border border-purple-500/30 backdrop-blur-md px-4 py-2 rounded flex items-center gap-3">
            <span className="font-mono text-purple-400 text-xs tracking-widest font-bold">SCORE</span>
            <span className="text-xl font-bold text-white font-mono tracking-wider">{stats.score.toLocaleString()}</span>
          </div>
        </div>

        {/* Center: Life indicators */}
        {gameState === 'PLAYING' && (
          <div className="hidden md:flex flex-col items-center bg-black/40 border border-red-500/20 px-8 py-2 rounded backdrop-blur-md max-w-sm w-full">
            <div className="w-full flex justify-between items-center mb-1">
              <span className="text-[10px] tracking-widest text-red-400 font-mono font-bold flex items-center gap-1.5 animate-pulse">
                <ShieldAlert size={12} /> SECURED LINE INTERFACE
              </span>
              <span className="font-mono text-xs font-bold text-white">{stats.health}% ARMOR</span>
            </div>
            <div className="w-full bg-slate-900 h-2 rounded-full overflow-hidden border border-red-900/40">
              <div 
                className="bg-gradient-to-r from-red-600 via-rose-500 to-amber-400 h-full transition-all duration-300"
                style={{ width: `${stats.health}%` }}
              />
            </div>
          </div>
        )}

        {/* Right Side: Combos, Stats and Controls */}
        <div className="flex gap-2 items-center pointer-events-auto">
          {stats.combo > 1 && (
            <div className="bg-gradient-to-r from-amber-600 to-yellow-500 text-transparent bg-clip-text px-3 py-1 animate-bounce font-mono text-lg font-black tracking-widest">
              X{stats.combo} COMBO
            </div>
          )}

          {/* Mute Button */}
          <button 
            onClick={toggleMute} 
            className="p-2.5 rounded bg-black/60 border border-slate-700/40 text-slate-400 hover:text-white transition-colors cursor-pointer hover:border-cyan-500/40"
            title="Toggle Mute"
            id="toggle-mute-button"
          >
            {isMuted ? <VolumeX size={18} /> : <Volume2 size={18} />}
          </button>

          {/* Pause Button */}
          {gameState === 'PLAYING' && (
            <button 
              onClick={handlePauseMission} 
              className="p-2.5 rounded bg-black/60 border border-slate-700/40 text-slate-400 hover:text-white transition-colors cursor-pointer hover:border-cyan-500/40"
              title="Pause Game"
              id="pause-mission-button"
            >
              <Pause size={18} />
            </button>
          )}
        </div>
      </header>

      {/* 2. GAME CONTAINER (3D Canvas + 2D Overlay Effects) */}
      <main 
        className="relative w-full h-full flex-grow flex items-center justify-center bg-black"
        onMouseDown={handleTriggerShoot}
      >
        <GameCanvas
          ref={canvasRef}
          stats={stats}
          weapon={weapon}
          gameState={gameState}
          isZoomed={isZoomed}
          onUpdateStats={setStats}
          onFireWeapon={handleWeaponFiredCallback}
          onReloadComplete={handleReloadCompleteCallback}
          onAddHitText={handleAddHitEffect}
        />

        {/* 3D Coords Floating Damage Numbers */}
        <div className="absolute inset-0 pointer-events-none overflow-hidden z-20">
          {hitEffects.map(fx => (
            <div
              key={fx.id}
              className="absolute transform -translate-x-1/2 -translate-y-1/2 select-none pointer-events-none font-mono animate-ping-once transition-all duration-1000 ease-out"
              style={{
                left: `${fx.x}%`,
                top: `${fx.y - 4}%`, // rise upwards slightly
                color: fx.isHeadshot ? '#ffd700' : '#4bf3ff',
                textShadow: fx.isHeadshot 
                  ? '0 0 10px rgba(255,215,0,0.8), 0 0 20px rgba(255,215,0,0.4), 1px 1px 1px black' 
                  : '0 0 8px rgba(75,243,255,0.7), 1px 1px 1px black'
              }}
            >
              <div className="flex flex-col items-center">
                {fx.isHeadshot && (
                  <span className="text-[10px] tracking-widest font-black uppercase text-amber-300">
                    HEADSHOT!
                  </span>
                )}
                <span className={`font-black ${fx.isHeadshot ? 'text-2xl scale-125' : 'text-sm'}`}>
                  {fx.text}
                </span>
                {fx.isHeadshot && <Skull size={14} className="text-amber-400 mt-0.5 animate-pulse" />}
              </div>
            </div>
          ))}
        </div>

        {/* DYNAMIC SCOPE OVERLAY (Renders only when zoomed) */}
        {gameState === 'PLAYING' && isZoomed && (
          <div className="absolute inset-0 z-30 pointer-events-none flex items-center justify-center bg-black/10">
            {/* Round Lens masking with vignette border frame */}
            <div className="absolute inset-0 bg-transparent flex items-center justify-center">
              {/* Massive surrounding vignette ring */}
              <div className="w-full h-full border-[25vw] sm:border-[30vh] border-black/95 rounded-none flex items-center justify-center">
                
                {/* Visual lens frame */}
                <div className="w-[85vw] h-[85vw] sm:w-[80vh] sm:h-[80vh] border-2 border-cyan-500/40 rounded-full relative overflow-hidden shadow-[inset_0_0_120px_rgba(0,0,0,0.95)]">
                  
                  {/* Subtle Scope cross lines */}
                  <div className="absolute inset-x-0 top-1/2 h-0.5 bg-cyan-500/30" />
                  <div className="absolute inset-y-0 left-1/2 w-0.5 bg-cyan-500/30" />
                  
                  {/* Center Dot Reticle */}
                  <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-2 h-2 rounded-full bg-red-500/90 shadow-[0_0_10px_#ff0000]" />

                  {/* Mil Dots Measurements indicators */}
                  <div className="absolute top-[35%] left-1/2 -translate-x-1/2 w-4 h-0.5 bg-cyan-400/50" />
                  <div className="absolute top-[42%] left-1/2 -translate-x-1/2 w-6 h-0.5 bg-cyan-400/50" />
                  <div className="absolute top-[58%] left-1/2 -translate-x-1/2 w-6 h-0.5 bg-cyan-400/50" />
                  <div className="absolute top-[65%] left-1/2 -translate-x-1/2 w-4 h-0.5 bg-cyan-400/50" />

                  {/* Horizontal Measurements hashes */}
                  <div className="absolute left-[35%] top-1/2 -translate-y-1/2 w-0.5 h-4 bg-cyan-400/50" />
                  <div className="absolute left-[42%] top-1/2 -translate-y-1/2 w-0.5 h-6 bg-cyan-400/50" />
                  <div className="absolute right-[42%] top-1/2 -translate-y-1/2 w-0.5 h-6 bg-cyan-400/50" />
                  <div className="absolute right-[35%] top-1/2 -translate-y-1/2 w-0.5 h-4 bg-cyan-400/50" />

                  {/* Static Grid Scan lines effect to feel technical */}
                  <div className="absolute inset-0 bg-gradient-to-b from-transparent via-[#00f3ff08] to-transparent bg-[length:100%_4px]" />

                  {/* Range Coordinates details inside HUD */}
                  <div className="absolute bottom-8 left-12 font-mono text-[9px] text-cyan-400/70 tracking-widest uppercase flex flex-col gap-0.5 select-none md:flex">
                    <span>ALT: 4.54m</span>
                    <span>WND: 1.2m/s W</span>
                    <span>HDG: 094°</span>
                  </div>

                  <div className="absolute bottom-8 right-12 font-mono text-[9px] text-red-500/80 tracking-widest uppercase flex flex-col gap-0.5 items-end leading-none md:flex">
                    <span className="font-extrabold animate-pulse">LSR ON</span>
                    <span>MAG PROX x5.5</span>
                    <span>CALB: COMPLETED</span>
                  </div>

                  {/* Top center targeting info */}
                  <div className="absolute top-8 left-1/2 -translate-x-1/2 font-mono text-center">
                    <div className="text-[10px] text-cyan-400 tracking-widest font-black uppercase animate-pulse">
                      TARGET ACQUISITION MATRIX
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* 2D HUD SIGHT MARKER (Standard Crosshair) */}
        {gameState === 'PLAYING' && !isZoomed && (
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none z-10 flex items-center justify-center">
            {/* Center crosshair dot and minimal cross arms */}
            <div className="w-1.5 h-1.5 rounded-full bg-cyan-400 shadow-[0_0_8px_#10f0f3]" />
            <div className="absolute w-8 h-8 border border-cyan-400/30 rounded-full animate-pulse" />
            <div className="absolute w-0.5 h-4 bg-cyan-400/40 -top-4" />
            <div className="absolute w-0.5 h-4 bg-cyan-400/40 -bottom-4" />
            <div className="absolute w-4 h-0.5 bg-cyan-400/40 -left-4" />
            <div className="absolute w-4 h-0.5 bg-cyan-400/40 -right-4" />
          </div>
        )}

        {/* ==============================================
             SCREENS INTERFACE MAP (Start, Over, Pause)
           ============================================== */}

        {/* A. START SCREEN */}
        {gameState === 'START' && (
          <div className="absolute inset-0 bg-[#04060fe8] backdrop-blur-md z-40 flex flex-col items-center justify-center p-6 text-center select-text">
            
            {/* Decentered glowing circular background elements */}
            <div className="absolute w-96 h-96 bg-cyan-600/10 rounded-full blur-[100px] top-1/3 -left-20 pointer-events-none" />
            <div className="absolute w-96 h-96 bg-purple-600/10 rounded-full blur-[100px] bottom-1/3 -right-20 pointer-events-none" />

            <div className="max-w-2xl w-full z-10 flex flex-col items-center bg-black/40 border border-slate-800/80 p-8 sm:p-12 rounded-lg backdrop-blur-xl shadow-2xl relative">
              
              {/* Badge */}
              <div className="inline-flex items-center gap-1.5 px-3 py-1 bg-cyan-950/60 border border-cyan-500/30 rounded-full text-[10px] tracking-widest text-cyan-400 uppercase font-black mb-6">
                <Target size={12} /> 3D SNIPER SIMULATION ENGINE
              </div>

              {/* Title Header with custom neon cyber glows */}
              <h1 className="text-4xl sm:text-6xl font-black tracking-tight text-white uppercase mb-2">
                HEADSHOT <span className="text-transparent bg-clip-text bg-gradient-to-r from-red-500 via-pink-500 to-amber-500 drop-shadow-[0_0_15px_rgba(255,59,59,0.3)]">MASTER 3D</span>
              </h1>
              
              <p className="text-slate-400 text-sm max-w-md mx-auto mb-8 leading-relaxed">
                横から歩いて侵入してくる戦闘ドローンや重装甲兵を射撃して死守せよ。<br />
                一撃必殺の「頭部（ヘッドショット）」を貫いて撃退しろ！
              </p>

              {/* Button Action */}
              <button
                onClick={handleStartMission}
                className="group relative px-10 py-5 bg-gradient-to-r from-cyan-600 to-purple-600 rounded text-sm tracking-widest text-white font-black uppercase hover:scale-[1.03] transition-all cursor-pointer shadow-[0_4px_25px_rgba(0,243,255,0.25)] flex items-center gap-3 active:scale-[0.98]"
                id="start-mission-cta"
              >
                <div className="absolute inset-0 bg-white/10 opacity-0 group-hover:opacity-100 transition-opacity rounded" />
                <Play size={16} fill="white" /> MISSION START
              </button>

              {/* Toggle Tutorial button */}
              <button 
                onClick={() => setShowTutorial(!showTutorial)}
                className="mt-4 text-xs font-bold text-slate-500 hover:text-cyan-400 flex items-center gap-1.5 cursor-pointer underline underline-offset-4 decoration-slate-700 hover:decoration-cyan-500 transition-all"
                id="toggle-tutorial-button"
              >
                <HelpCircle size={14} /> 操作説明と攻略のヒント
              </button>

              {/* Interactive collapsible Tutorial block */}
              {showTutorial && (
                <div className="w-full mt-6 p-4 bg-slate-950/80 border border-cyan-700/20 rounded text-left font-mono text-xs text-slate-300 leading-relaxed max-h-56 overflow-y-auto">
                  <div className="font-extrabold text-cyan-400 uppercase mb-2 flex items-center gap-1">
                    <Crosshair size={12} /> COMMAND CONTROL (キーボード & マウス)
                  </div>
                  <ul className="list-disc pl-4 space-y-1 mb-4 text-slate-400">
                    <li><strong className="text-white">左クリック (射撃):</strong> 引き金をひき弾を発射する。</li>
                    <li><strong className="text-white">スペースキー / Shiftキー (スコープズーム):</strong> ズーム倍率を5.5倍に変更（手ブレが伴うが精密なヘッドショットが狙える）。</li>
                    <li><strong className="text-white">Rキー (リロード):</strong> 弾薬をマガジンいっぱいに補填する（1.4秒の装填硬直）。</li>
                  </ul>

                  <div className="font-extrabold text-amber-400 uppercase mb-2 flex items-center gap-1">
                    <Zap size={12} /> MISSION DETAILS (作戦攻略のガイド)
                  </div>
                  <ul className="list-disc pl-4 space-y-1 text-slate-400">
                    <li><strong className="text-white">頭部破壊ボーナス:</strong> 胴体に比べて3.5倍の破壊力。基本スコアも大幅上昇（150点）。</li>
                    <li><strong className="text-white">ヘルメット (防具):</strong> 一部の兵士は強固なヘルメットを着用。胴体を3発撃つか、ヘッドショットを2発当てる必要がある（1発目でヘルメット吹き飛び）。</li>
                    <li><strong className="text-white">連続コンボ:</strong> 敵を仕留めるかヒットさせる限り倍率が増加！拠点にダメージが入ると倍率は完全にリセットされます。</li>
                  </ul>
                </div>
              )}

              {/* Dynamic Local High Scores Display Board */}
              <div className="w-full mt-8 pt-8 border-t border-slate-900">
                <h3 className="font-mono text-xs tracking-widest text-slate-500 uppercase font-bold mb-4 flex items-center justify-center gap-1.5">
                  <Sparkles size={12} /> LOCAL HALL OF FAME (ハイスコア)
                </h3>
                {highScores.length > 0 ? (
                  <div className="grid grid-cols-1 gap-2 max-w-md mx-auto">
                    {highScores.map((score, idx) => (
                      <div 
                        key={idx}
                        className={`flex justify-between items-center px-4 py-2 bg-slate-950/40 border rounded font-mono text-xs ${
                          idx === 0 ? 'border-amber-500/30 bg-amber-950/10 text-amber-200' : 'border-slate-800/40 text-slate-400'
                        }`}
                      >
                        <div className="flex gap-2 items-center">
                          <span className={`${idx === 0 ? 'text-amber-400 font-extrabold' : 'text-slate-600'}`}>0{idx + 1}</span>
                          <span className="text-white font-bold">{score.score.toLocaleString()} PTS</span>
                        </div>
                        <div className="flex gap-4">
                          <span>WAVE {score.wave}</span>
                          <span className="opacity-70">{score.headshots} HS</span>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="font-mono text-xs text-slate-600">記録未登録</p>
                )}
              </div>
            </div>
          </div>
        )}

        {/* B. PAUSED OVERLAY */}
        {gameState === 'PAUSED' && (
          <div className="absolute inset-0 bg-black/80 backdrop-blur-md z-40 flex flex-col items-center justify-center p-6 text-center animate-fade-in">
            <div className="max-w-md w-full bg-[#050914] border border-cyan-500/20 p-8 rounded-lg shadow-2xl">
              <span className="text-[10px] tracking-widest text-cyan-400 font-mono font-black uppercase mb-1 flex items-center justify-center gap-1.5 animate-pulse">
                <Target size={14} /> TRANSMISSION SUSPENDED
              </span>
              <h2 className="text-3xl font-black text-white uppercase mb-8 font-mono">MISSION PAUSED</h2>

              <div className="flex flex-col gap-3">
                <button
                  onClick={handleResumeMission}
                  className="w-full py-4 bg-cyan-600 hover:bg-cyan-500 rounded text-sm tracking-widest text-white font-black uppercase transition-all cursor-pointer flex items-center justify-center gap-2"
                  id="resume-mission-button-overlay"
                >
                  <Play size={14} fill="white" /> RESUME MISSION
                </button>
                <button
                  onClick={handleAbortMission}
                  className="w-full py-4 bg-slate-900 hover:bg-slate-800 border border-slate-800 hover:border-slate-700/60 rounded text-sm tracking-widest text-slate-400 hover:text-white transition-all cursor-pointer flex items-center justify-center gap-2"
                  id="abort-mission-button"
                >
                  <RotateCcw size={14} /> ABORT TO BASE
                </button>
              </div>
            </div>
          </div>
        )}

        {/* C. GAMEOVER OVERLAY SCREEN */}
        {gameState === 'GAMEOVER' && (
          <div className="absolute inset-0 bg-black/95 z-40 flex flex-col items-center justify-center p-6 text-center select-text">
            <div className="max-w-md w-full bg-[#0d070a] border border-red-500/30 p-8 rounded-lg shadow-2xl relative">
              
              {/* Critical Red Glow backdrop */}
              <div className="absolute w-40 h-40 bg-red-600/10 rounded-full blur-[60px] top-1/4 left-1/4 pointer-events-none" />

              <span className="text-[10px] tracking-widest text-red-500 font-mono font-black uppercase mb-2 flex items-center justify-center gap-1.5 animate-pulse">
                <ShieldAlert size={14} /> SECURITY FORCES EXHAUSTED
              </span>
              
              <h2 className="text-4xl font-extrabold text-transparent bg-clip-text bg-gradient-to-r from-red-600 to-rose-400 uppercase mb-8 font-mono tracking-wider drop-shadow-lg">
                MISSION FAILED
              </h2>

              {/* MISSION RESULTS */}
              <div className="bg-black/60 border border-red-950 px-4 py-6 rounded mb-8 font-mono space-y-3.5 text-left text-sm text-slate-300">
                <div className="flex justify-between border-b border-slate-900 pb-1.5">
                  <span className="text-slate-500 uppercase">FINAL SCORE</span>
                  <span className="text-white font-black text-lg">{stats.score.toLocaleString()}</span>
                </div>
                <div className="flex justify-between border-b border-slate-900 pb-1.5">
                  <span className="text-slate-500 uppercase">CLEAR WAVE</span>
                  <span className="text-cyan-400 font-bold">WAVE {stats.wave}</span>
                </div>
                <div className="flex justify-between border-b border-slate-900 pb-1.5">
                  <span className="text-slate-500 uppercase">TOTAL KILLS</span>
                  <span className="text-white font-bold">{stats.kills}</span>
                </div>
                <div className="flex justify-between border-b border-slate-900 pb-1.5">
                  <span className="text-slate-500 uppercase">HEADSHOTS</span>
                  <span className="text-amber-400 font-bold flex items-center gap-1">
                    <Skull size={12} /> {stats.headshots}
                  </span>
                </div>
                <div className="flex justify-between border-b border-slate-900 pb-1.5">
                  <span className="text-slate-500 uppercase">ACCURACY RATE</span>
                  <span className="text-white font-bold">
                    {stats.totalShots > 0 
                      ? `${Math.floor((stats.hits / stats.totalShots) * 100)}%` 
                      : '0%'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500 uppercase">MAX COMBO</span>
                  <span className="text-purple-400 font-bold">{stats.maxCombo}x</span>
                </div>
              </div>

              {/* Big High score confirmation flare */}
              {highScores.length > 0 && stats.score >= highScores[0].score && stats.score > 0 && (
                <div className="mb-6 inline-flex items-center gap-1.5 px-4 py-1.5 bg-yellow-950/60 border border-yellow-500/40 rounded-full text-xs tracking-widest text-yellow-300 uppercase font-black animate-bounce">
                  🏆 NEW PERSONAL BEST SCORE!
                </div>
              )}

              {/* RETRY ACTIONS */}
              <button
                onClick={handleStartMission}
                className="w-full py-4.5 bg-gradient-to-r from-red-600 to-rose-600 rounded text-sm tracking-widest text-white font-black uppercase hover:scale-[1.01] transition-all cursor-pointer shadow-[0_4px_20px_rgba(239,68,68,0.2)] flex items-center justify-center gap-2"
                id="retry-mission-cta"
              >
                <RotateCcw size={16} /> REPLAY SIMULATION
              </button>

              <button
                onClick={handleAbortMission}
                className="w-full mt-3 py-3.5 bg-slate-950 hover:bg-slate-900 border border-slate-900 rounded text-xs tracking-widest text-slate-500 hover:text-slate-300 transition-all cursor-pointer"
                id="abort-to-base-from-gameover"
              >
                ABORT DEBRIEFING
              </button>
            </div>
          </div>
        )}
      </main>

      {/* 3. FOOTER WEAPON CONTROL HUD PANEL */}
      <footer className="w-full p-4.5 bg-gradient-to-t from-[#02050e] to-[#04091a92] border-t border-slate-900/60 z-20 flex flex-col sm:flex-row gap-4 justify-between items-center">
        
        {/* Left item: Tactical Weapon identity card with level meters */}
        <div className="flex items-center gap-3 w-full sm:w-auto">
          <div className="bg-slate-950/60 p-2.5 border border-slate-800/80 rounded relative flex items-center justify-center">
            <Crosshair className="text-cyan-400" size={22} />
            <div className="absolute -top-1.5 -right-1.5 px-1 bg-gradient-to-r from-amber-500 to-yellow-500 text-black text-[9px] font-black rounded-sm border border-amber-300">
              LV.{weapon.level}
            </div>
          </div>
          <div className="font-mono leading-none flex flex-col gap-1 w-48 sm:w-56 max-w-full">
            <div className="flex justify-between items-center w-full">
              <span className="text-[9px] text-slate-500 tracking-wider font-bold uppercase">ASSIGNED ARM</span>
              {weapon.level === 5 ? (
                <span className="text-[8px] text-amber-400 font-extrabold animate-pulse">LEVEL MAXED</span>
              ) : (
                <span className="text-[8px] text-cyan-400 font-extrabold uppercase">
                  UPGRADE: {stats.kills} / {getKillsThresholdForLevel(weapon.level)}
                </span>
              )}
            </div>
            <div className="text-xs text-white font-black uppercase tracking-wider truncate" title={weapon.name}>
              {weapon.name}
            </div>
            
            {/* Progress bar to next upgrade level */}
            <div className="w-full bg-slate-950 h-1.5 rounded-full overflow-hidden border border-slate-800/60 mt-0.5">
              <div 
                className="bg-gradient-to-r from-cyan-500 via-purple-500 to-amber-400 h-full transition-all duration-300"
                style={{ 
                  width: `${
                    weapon.level === 5 
                      ? 100 
                      : Math.min(100, Math.max(0, 
                          ((stats.kills - getPrevKillsThresholdForLevel(weapon.level)) / 
                           (getKillsThresholdForLevel(weapon.level) - getPrevKillsThresholdForLevel(weapon.level))) * 100
                        ))
                  }%` 
                }}
              />
            </div>
          </div>
        </div>

        {/* Center item: Bullet clip layout */}
        <div className="flex gap-8 items-center w-full justify-around sm:justify-center sm:gap-12 flex-grow">
          
          {/* Bullet count visualization */}
          <div className="flex flex-col items-center">
            <div className="flex gap-1.5 mb-1.5 h-6 items-end">
              {Array.from({ length: weapon.maxAmmo }).map((_, idx) => {
                const isLoaded = idx < weapon.ammo;
                return (
                  <div 
                    key={idx}
                    className={`w-2.5 rounded-t transition-all duration-300 ${
                      isLoaded 
                        ? 'bg-gradient-to-t from-cyan-600 to-cyan-400 h-6 filter drop-shadow-[0_0_3px_rgba(34,211,238,0.4)]' 
                        : 'bg-slate-800/50 h-2'
                    }`} 
                  />
                );
              })}
            </div>
            <div className="font-mono text-center">
              <span className={`text-xl font-bold tracking-wider ${weapon.ammo === 0 ? 'text-red-500 animate-pulse' : 'text-white'}`}>
                {isReloading ? '--' : weapon.ammo}
              </span>
              <span className="text-slate-500 text-xs"> / {weapon.maxAmmo} ROUNDS</span>
            </div>
          </div>

          {/* Action Cams buttons */}
          <div className="flex gap-2">
            
            {/* Direct scope zoom trigger */}
            <button
              onMouseDown={handleToggleZoom}
              className={`px-5 py-3 rounded font-mono text-xs tracking-widest font-extrabold uppercase border cursor-pointer select-none transition-all flex items-center gap-2 ${
                isZoomed 
                  ? 'bg-cyan-500 text-black border-cyan-400 font-black shadow-[0_0_15px_rgba(6,182,212,0.3)]' 
                  : 'bg-black/60 text-slate-400 border-slate-800 hover:text-white hover:border-slate-700'
              }`}
              title="Toggle Scope zoom (Spacebar / Shift)"
              id="scope-zoom-button"
            >
              <Eye size={14} />
              {isZoomed ? `ZOOMED ${weapon.zoomLevel}x` : 'ZOOM SCOPE'}
            </button>

            {/* Direct manual Reload clip */}
            <button
              onClick={handleTriggerReload}
              disabled={isReloading || weapon.ammo === weapon.maxAmmo}
              className={`px-5 py-3 rounded font-mono text-xs tracking-widest font-extrabold uppercase border cursor-pointer transition-all flex items-center gap-2 ${
                isReloading
                  ? 'bg-slate-900 border-slate-800 text-slate-500 cursor-not-allowed animate-pulse'
                  : weapon.ammo === 0
                    ? 'bg-red-950 border-red-500/80 text-red-200 hover:bg-red-900 hover:scale-[1.01]'
                    : 'bg-black/60 text-slate-400 border-slate-800 hover:text-white hover:border-slate-700'
              }`}
              title="Manual Reload (R)"
              id="reload-button"
            >
              <RotateCcw size={14} className={isReloading ? "animate-spin" : ""} />
              {isReloading ? 'LOADING...' : 'RELOAD (R)'}
            </button>
          </div>
        </div>

        {/* Right item: HUD controls key guides */}
        <div className="hidden lg:flex flex-col items-end font-mono leading-relaxed text-[10px] text-slate-500 select-none text-right">
          <div><strong className="text-slate-400">CLICK:</strong> 射撃発射</div>
          <div><strong className="text-slate-400">SPACE or SHIFTキー:</strong> ズーム切り替え</div>
          <div><strong className="text-slate-400">Rキー:</strong> 弾薬リロード | <strong className="text-slate-400">ESC:</strong> ポーズ表示</div>
        </div>
      </footer>
    </div>
  );
}
