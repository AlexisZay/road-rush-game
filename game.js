// Wrapped in an IIFE to prevent global scope pollution
(() => {
  const canvas = document.getElementById("game");
  if (!canvas) return; 
  
  const ctx = canvas.getContext("2d");
  const scoreEl = document.getElementById("score");
  const kmhEl = document.getElementById("kmh");
  const bgMusic = document.getElementById("bg-music");

  const TURN_SPEED = 3;
  const TARGET_FPS = 60;
  const FRAME_MS = 1000 / TARGET_FPS;

  const road = { width: canvas.width * 0.8, laneMarkerWidth: 4, laneMarkerHeight: 30, laneGap: 20, offsetY: 0 };
  const centerX = canvas.width / 2;
  const halfRoad = road.width / 2;
  const subLaneWidth = halfRoad / 2;

  const farLeftX     = centerX - halfRoad + subLaneWidth / 2;
  const centerLeftX  = centerX - subLaneWidth / 2;
  const centerRightX = centerX + subLaneWidth / 2;
  const farRightX    = centerX + halfRoad - subLaneWidth / 2;

  const car = { x: centerRightX, y: canvas.height * 0.75, width: 40, height: 70, speed: 0, maxSpeed: 10, accel: 0.2, braking: 0.3, friction: 0.05 };

  const keys = {};
  let score = 0;
  let gameStarted = false; 
  let gameOver = false;
  let scoreSaved = false;  
  let reverseTimer = 0;
  let centerTimer = 0; 
  let wrongWayTimer = 0; 
  let muted = false;
  let playerName = "Anonymous"; 

  // POWERUP VARIABLES
  const powerups = [];
  const powerupSpawnInterval = 12000; // Spawns every 12 seconds
  let lastPowerupSpawn = 0;
  let isInvincible = false;
  let invincibilityTimer = 0;

  const traffic = [];
  const skidMarks = []; 
  const spawnInterval = 2500;
  let lastSpawn = 0;

  window.addEventListener("keydown", e => {
    keys[e.key] = true;
    if (e.key === " ") e.preventDefault(); 
    if (!gameStarted && e.key === "Enter") window.startGame();
    if (gameOver && e.key === "Enter") restart();
  });

  window.addEventListener("keyup", e => { keys[e.key] = false; });

  window.startGame = () => {
    const nameInput = document.getElementById("player-name-input");
    if (nameInput && nameInput.value.trim() !== "") playerName = nameInput.value.trim();
    else playerName = "Anonymous";

    const startScreen = document.getElementById("start-screen");
    if (startScreen) startScreen.style.display = "none";
    
    if (bgMusic && !muted) {
      bgMusic.volume = 0.5;
      bgMusic.play().catch(e => console.log("Audio play prevented", e));
    }

    gameStarted = true;
    lastTime = performance.now(); 
    restart();
  };

  window.restartGame = () => { if (gameOver || true) restart(); };
  
  // FIXED MUTE LOGIC
  window.toggleMute = () => {
    muted = !muted;
    document.getElementById("btn-mute").textContent = muted ? "🔇" : "🔈";
    if (bgMusic) {
      bgMusic.muted = muted;
      // If unmuting while the game is running, ensure it plays
      if (!muted && gameStarted) {
        bgMusic.play().catch(e => console.log("Audio play prevented", e));
      }
    }
  };

  function saveHighScore() {
    if (scoreSaved || score === 0) return;
    scoreSaved = true;
    
    const existingScores = JSON.parse(localStorage.getItem('roadRushScores')) || [];
    const existingPlayerIndex = existingScores.findIndex(entry => entry.name.toLowerCase() === playerName.toLowerCase());

    if (existingPlayerIndex !== -1) {
      if (score > existingScores[existingPlayerIndex].score) {
        existingScores[existingPlayerIndex].score = score;
        existingScores[existingPlayerIndex].date = new Date().toLocaleDateString();
      } else return; 
    } else {
      existingScores.push({ name: playerName, date: new Date().toLocaleDateString(), score: score });
    }
    
    existingScores.sort((a, b) => b.score - a.score);
    localStorage.setItem('roadRushScores', JSON.stringify(existingScores.slice(0, 10)));
  }

  function restart() {
    gameOver = false; scoreSaved = false; score = 0; reverseTimer = 0; centerTimer = 0; wrongWayTimer = 0; 
    scoreEl.textContent = "0"; traffic.length = 0; skidMarks.length = 0; car.x = centerRightX; car.speed = 0;
    
    // Reset Powerup variables
    powerups.length = 0;
    isInvincible = false;
    invincibilityTimer = 0;
  }

  function spawnTraffic(timestamp) {
    if (timestamp - lastSpawn < spawnInterval) return;
    const isOncoming = Math.random() < 0.5;
    const validLanes = isOncoming ? [farLeftX, centerLeftX] : [centerRightX, farRightX];
    const aiSpeed = 4 + Math.random() * 2; 
    let spawnY = -80; 
    if (!isOncoming && car.speed < aiSpeed) spawnY = canvas.height + 80; 

    const freeLanes = validLanes.filter(laneX => !traffic.some(t => t.x === laneX && Math.abs(t.y - spawnY) < 150));
    if (freeLanes.length === 0) return; 

    lastSpawn = timestamp;
    traffic.push({ width: 40, height: 70, isOncoming, color: isOncoming ? "#4dabf7" : "#ffc857", x: freeLanes[Math.floor(Math.random() * freeLanes.length)], y: spawnY, speed: aiSpeed });
  }

  function spawnPowerups(timestamp) {
    if (timestamp - lastPowerupSpawn < powerupSpawnInterval) return;
    const validLanes = [farLeftX, centerLeftX, centerRightX, farRightX];
    const spawnX = validLanes[Math.floor(Math.random() * validLanes.length)];
    lastPowerupSpawn = timestamp;
    powerups.push({ x: spawnX, y: -80, width: 24, height: 24 });
  }

  function updatePowerups(timeScale, delta) {
    // Manage Shield Timer
    if (isInvincible) {
      invincibilityTimer -= delta;
      if (invincibilityTimer <= 0) {
        isInvincible = false;
        invincibilityTimer = 0;
      }
    }

    // Move & collect powerups
    for (let i = powerups.length - 1; i >= 0; i--) {
      const p = powerups[i];
      p.y += car.speed * timeScale;

      if (isColliding(car, p)) {
        isInvincible = true;
        invincibilityTimer = 10000; // 10 seconds of invincibility
        powerups.splice(i, 1);
        continue;
      }

      if (p.y > canvas.height + 50) powerups.splice(i, 1);
    }
  }

  function updatePlayer(delta, timeScale) {
    let isBraking = false; 
    if (keys[" "]) {
      if (car.speed > 2) isBraking = true; 
      car.speed = 0; road.offsetY += car.speed * timeScale;
      if (road.offsetY > road.laneMarkerHeight + road.laneGap) road.offsetY = 0; kmhEl.textContent = "0";
    } else {
      if (keys["ArrowUp"] || keys["w"] || keys["W"]) car.speed += car.accel * timeScale;
      if (keys["ArrowDown"] || keys["s"] || keys["S"]) { car.speed -= car.braking * timeScale; if (car.speed > 2) isBraking = true; }
    }

    if (isBraking) skidMarks.push({ x: car.x, y: car.y + car.height / 2 - 5, alpha: 0.6 });

    if (car.speed > car.maxSpeed) car.speed = car.maxSpeed;
    if (car.speed < -car.maxSpeed / 2) car.speed = -car.maxSpeed / 2;

    if (car.speed > 0) { car.speed -= car.friction * timeScale; if (car.speed < 0) car.speed = 0; } 
    else if (car.speed < 0) { car.speed += car.friction * timeScale; if (car.speed > 0) car.speed = 0; }

    if (car.speed < 0) { reverseTimer += delta; if (reverseTimer >= 500) { score = Math.max(0, score - 1); scoreEl.textContent = score; reverseTimer = 0; } } 
    else { reverseTimer = 0; }

    if (car.speed !== 0) {
      if (keys["ArrowLeft"] || keys["a"] || keys["A"]) car.x -= TURN_SPEED * timeScale;
      if (keys["ArrowRight"] || keys["d"] || keys["D"]) car.x += TURN_SPEED * timeScale;
    }

    const roadLeft  = centerX - road.width / 2 + car.width / 2; const roadRight = centerX + road.width / 2 - car.width / 2;
    if (car.x < roadLeft) car.x = roadLeft; if (car.x > roadRight) car.x = roadRight;
    if (car.x <= roadLeft + 15 || car.x >= roadRight - 15) gameOver = true;

    if (Math.abs(car.x - centerX) < 20) { centerTimer += delta; if (centerTimer >= 3000) gameOver = true; } else { centerTimer = 0; }
    if (car.x < centerX - 20) { wrongWayTimer += delta; if (wrongWayTimer >= 3000) gameOver = true; } else { wrongWayTimer = 0; }

    const kmh = Math.round(Math.abs(car.speed) * 20);
    kmhEl.textContent = car.speed < 0 ? `R ${kmh}` : kmh;
    road.offsetY += car.speed * timeScale;
    if (road.offsetY > road.laneMarkerHeight + road.laneGap) road.offsetY = 0;
  }

  function updateTraffic(timeScale) {
    for (let i = 0; i < traffic.length; i++) {
      for (let j = i + 1; j < traffic.length; j++) {
        const t1 = traffic[i], t2 = traffic[j];
        if (t1.x === t2.x && t1.isOncoming === t2.isOncoming) {
          const dist = Math.abs(t1.y - t2.y); const minDist = t1.height + 25; 
          if (dist < minDist) {
            const slowerSpeed = Math.min(t1.speed, t2.speed); t1.speed = slowerSpeed; t2.speed = slowerSpeed;
            if (t1.y < t2.y) t1.y = t2.y - (minDist - dist) / 2; else t2.y = t1.y - (minDist - dist) / 2;
          }
        }
      }
    }
    for (let i = traffic.length - 1; i >= 0; i--) {
      const t = traffic[i];
      if (t.isOncoming) { t.y += (t.speed + car.speed) * timeScale; } else { t.y += (car.speed - t.speed) * timeScale; }
      if (t.y > canvas.height + 120) { traffic.splice(i, 1); if (car.speed > 0.5) { score += 10; scoreEl.textContent = score; } } 
      else if (t.y < -120) { traffic.splice(i, 1); }
    }
  }

  function updateSkidMarks(timeScale) {
    for (let i = skidMarks.length - 1; i >= 0; i--) {
      const mark = skidMarks[i]; mark.y += car.speed * timeScale; mark.alpha -= 0.015 * timeScale; 
      if (mark.alpha <= 0 || mark.y > canvas.height + 50) skidMarks.splice(i, 1);
    }
  }

  function isColliding(a, b) { return !(a.x + a.width / 2 < b.x - b.width / 2 || a.x - a.width / 2 > b.x + b.width / 2 || a.y + a.height / 2 < b.y - b.height / 2 || a.y - a.height / 2 > b.y + b.height / 2); }

  function drawRoad() { 
    ctx.fillStyle = "#223826"; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.fillStyle = "#2b2e35"; ctx.fillRect(centerX - road.width / 2, 0, road.width, canvas.height);
    const segment = road.laneMarkerHeight + road.laneGap;
    for (let y = -segment; y < canvas.height + segment; y += segment) {
      ctx.fillStyle = "#ffffff"; ctx.fillRect(centerX - road.width / 2 - 8, y + road.offsetY, 8, segment / 2); ctx.fillRect(centerX + road.width / 2, y + road.offsetY, 8, segment / 2);
      ctx.fillStyle = "#ff4d6d"; ctx.fillRect(centerX - road.width / 2 - 8, y + road.offsetY + segment / 2, 8, segment / 2); ctx.fillRect(centerX + road.width / 2, y + road.offsetY + segment / 2, 8, segment / 2);
    }
    ctx.fillStyle = "#f3f3f3"; ctx.fillRect(centerX - road.width / 2, 0, 4, canvas.height); ctx.fillRect(centerX + road.width / 2 - 4, 0, 4, canvas.height);
    ctx.fillStyle = "#ffd93b"; for (let y = -segment; y < canvas.height + segment; y += segment) ctx.fillRect(centerX - 3, y + road.offsetY, 6, road.laneMarkerHeight);
    ctx.fillStyle = "#ffffff"; ctx.globalAlpha = 0.5;
    for (let y = -segment; y < canvas.height + segment; y += segment) { ctx.fillRect(centerX - halfRoad / 2 - 2, y + road.offsetY, 4, road.laneMarkerHeight); ctx.fillRect(centerX + halfRoad / 2 - 2, y + road.offsetY, 4, road.laneMarkerHeight); }
    ctx.globalAlpha = 1.0;
  }

  function drawSkidMarks() { 
    for (const mark of skidMarks) {
      if (mark.alpha <= 0) continue;
      ctx.fillStyle = `rgba(15, 15, 15, ${mark.alpha})`; ctx.fillRect(mark.x - car.width / 2 + 4, mark.y, 6, 12); ctx.fillRect(mark.x + car.width / 2 - 10, mark.y, 6, 12);
    }
  }

  function roundRect(ctx, x, y, w, h, r, color) { 
    ctx.fillStyle = color; ctx.beginPath();
    ctx.moveTo(x - w/2 + r, y - h/2); ctx.lineTo(x + w/2 - r, y - h/2); ctx.quadraticCurveTo(x + w/2, y - h/2, x + w/2, y - h/2 + r); ctx.lineTo(x + w/2, y + h/2 - r);
    ctx.quadraticCurveTo(x + w/2, y + h/2, x + w/2 - r, y + h/2); ctx.lineTo(x - w/2 + r, y + h/2); ctx.quadraticCurveTo(x - w/2, y + h/2, x - w/2, y + h/2 - r); ctx.lineTo(x - w/2, y - h/2 + r); ctx.quadraticCurveTo(x - w/2, y - h/2, x - w/2 + r, y - h/2); ctx.closePath(); ctx.fill();
  }

  function drawCarShape(w, h, bodyColor) { 
    roundRect(ctx, 0, 0, w, h, 10, bodyColor);
    ctx.fillStyle = "#e0f4ff"; ctx.fillRect(-w/2 + 6, -h/2 + 10, w - 12, 18);
    ctx.fillStyle = "#fff9c4"; ctx.fillRect(-w/2 + 6, -h/2 + 2, 10, 6); ctx.fillRect(w/2 - 16, -h/2 + 2, 10, 6);
    ctx.fillStyle = "#ff3333"; ctx.fillRect(-w/2 + 6, h/2 - 8, 10, 5); ctx.fillRect(w/2 - 16, h/2 - 8, 10, 5);
  }

  function drawPowerups() {
    for (const p of powerups) {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.fillStyle = "#00ffff"; // Cyan
      ctx.shadowBlur = 15;
      ctx.shadowColor = "#00ffff";
      ctx.beginPath();
      ctx.arc(0, 0, 12, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#fff";
      ctx.shadowBlur = 0;
      ctx.beginPath();
      ctx.arc(0, 0, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function drawCar() { 
    ctx.save(); 
    ctx.translate(car.x, car.y); 
    
    // Draw Invincibility Shield Aura
    if (isInvincible) {
       // Blink the shield in the last 2 seconds to warn the player
       if (invincibilityTimer > 2000 || Math.floor(performance.now() / 150) % 2 === 0) {
          ctx.strokeStyle = "#00ffff";
          ctx.lineWidth = 4;
          ctx.shadowBlur = 15;
          ctx.shadowColor = "#00ffff";
          roundRect(ctx, 0, 0, car.width + 12, car.height + 12, 12, "transparent");
          ctx.stroke();
       }
    }
    
    drawCarShape(car.width, car.height, "#ff4d6d"); 
    ctx.restore(); 
  }

  function drawTraffic() { 
    for (const t of traffic) { 
      ctx.save(); 
      ctx.translate(t.x, t.y); 
      if (t.isOncoming) ctx.rotate(Math.PI); 
      // Make traffic semi-transparent when player is invincible
      if (isInvincible) ctx.globalAlpha = 0.5; 
      drawCarShape(t.width, t.height, t.color); 
      ctx.restore(); 
    } 
  }

  function drawWarning() { 
    let activeTimer = 0; let warningText = "";
    if (wrongWayTimer > 0) { activeTimer = wrongWayTimer; warningText = "⚠️ WRONG WAY!"; } else if (centerTimer > 0) { activeTimer = centerTimer; warningText = "⚠️ OFF THE LINE!"; }
    
    if (activeTimer > 0 && !gameOver) {
      ctx.fillStyle = activeTimer % 500 < 250 ? "#ff4d6d" : "#ffffff"; ctx.font = "bold 22px system-ui"; ctx.textAlign = "center"; ctx.fillText(warningText, centerX, canvas.height * 0.35);
      const barWidth = 180; const progress = activeTimer / 3000;
      ctx.fillStyle = "rgba(0, 0, 0, 0.7)"; ctx.fillRect(centerX - barWidth / 2, canvas.height * 0.35 + 15, barWidth, 12);
      ctx.fillStyle = "#ff4d6d"; ctx.fillRect(centerX - barWidth / 2, canvas.height * 0.35 + 15, barWidth * progress, 12);
    }

    // Display Shield Timer
    if (isInvincible && !gameOver) {
      ctx.fillStyle = "#00ffff";
      ctx.font = "bold 22px system-ui";
      ctx.textAlign = "center";
      ctx.shadowBlur = 10;
      ctx.shadowColor = "#00ffff";
      ctx.fillText(`SHIELD: ${Math.ceil(invincibilityTimer / 1000)}s`, centerX, 50);
      ctx.shadowBlur = 0; // Reset shadow
    }
  }

  function drawGameOver() {
    ctx.fillStyle = "rgba(0,0,0,0.65)"; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.textAlign = "center"; ctx.font = "bold 32px system-ui"; ctx.fillStyle = "#ff4d6d";
    if (centerTimer >= 3000 || wrongWayTimer >= 3000) ctx.fillText("🚔 BUSTED!", canvas.width / 2, canvas.height / 2 - 30); else ctx.fillText("💥 CRASH!", canvas.width / 2, canvas.height / 2 - 30);
    ctx.font = "18px system-ui"; ctx.fillStyle = "#fff"; ctx.fillText(`Final Score: ${score}`, canvas.width / 2, canvas.height / 2 + 10);
    ctx.font = "14px system-ui"; ctx.fillStyle = "#aaa"; ctx.fillText("Press Enter or click ↺ Restart", canvas.width / 2, canvas.height / 2 + 40);
  }

  // ENSURE ONLY ONE LOOP FUNCTION EXISTS
  let lastTime = performance.now();

  function loop(timestamp) {
    const delta = timestamp - lastTime;
    lastTime = timestamp;
    const timeScale = delta / FRAME_MS; 

    if (gameStarted && !gameOver) {
      updatePlayer(delta, timeScale); 
      updateTraffic(timeScale); 
      updateSkidMarks(timeScale); 
      
      spawnTraffic(timestamp);
      spawnPowerups(timestamp);
      updatePowerups(timeScale, delta);

      // Check collision with traffic ONLY if not invincible
      if (!isInvincible) {
        for (const t of traffic) { 
          if (isColliding(car, t)) { gameOver = true; break; } 
        }
      }
    } else if (gameStarted && gameOver) { 
      saveHighScore(); 
    }

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    drawRoad(); 
    
    if (gameStarted) { 
      drawPowerups(); 
      drawSkidMarks(); 
      drawTraffic(); 
      drawCar(); 
      drawWarning(); 
      if (gameOver) drawGameOver(); 
    }
    
    requestAnimationFrame(loop);
  }

  requestAnimationFrame(loop);
})();