(() => {
  'use strict';

  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ========================================================================
     1. 3D Orbital Canvas (Hero Background)
     ======================================================================== */
  const canvas = document.getElementById('orbital-canvas');
  if (canvas) {
    const ctx = canvas.getContext('2d');
    let width = 0;
    let height = 0;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    let mouseX = 0;
    let mouseY = 0;
    let targetMouseX = 0;
    let targetMouseY = 0;

    const rings = [
      { radius: 265, tiltX: 0.58, tiltY: 0.18, speed: 0.00038, color: '#60a5fa', arcs: 3, width: 1.6 },
      { radius: 335, tiltX: -0.45, tiltY: 0.34, speed: -0.00028, color: '#34d399', arcs: 2, width: 1.4 },
      { radius: 405, tiltX: 0.32, tiltY: -0.42, speed: 0.00022, color: '#a78bfa', arcs: 3, width: 1.4 },
      { radius: 475, tiltX: -0.22, tiltY: -0.18, speed: -0.00016, color: '#fb923c', arcs: 2, width: 1.2 },
    ];

    const nodes = [
      { ringIdx: 0, angle: 0.4, label: '[ ]', color: '#60a5fa' },
      { ringIdx: 1, angle: 2.3, label: 'O(n)', color: '#34d399' },
      { ringIdx: 2, angle: 4.1, label: 'DP', color: '#a78bfa' },
      { ringIdx: 3, angle: 5.5, label: 'BFS', color: '#fb923c' },
    ];

    function resize() {
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    window.addEventListener('resize', resize, { passive: true });
    window.addEventListener(
      'mousemove',
      (e) => {
        targetMouseX = (e.clientX / window.innerWidth - 0.5) * 0.22;
        targetMouseY = (e.clientY / window.innerHeight - 0.5) * 0.22;
      },
      { passive: true }
    );

    function project3D(x, y, z, cx, cy, scale) {
      const fov = 720;
      const perspective = fov / (fov + z);
      return {
        x: cx + x * perspective * scale,
        y: cy + y * perspective * scale,
        p: perspective,
        z,
      };
    }

    function rotatePoint(x, y, z, rx, ry) {
      const cosY = Math.cos(ry);
      const sinY = Math.sin(ry);
      const x1 = x * cosY - z * sinY;
      const z1 = z * cosY + x * sinY;

      const cosX = Math.cos(rx);
      const sinX = Math.sin(rx);
      const y2 = y * cosX - z1 * sinX;
      const z2 = z1 * cosX + y * sinX;
      return { x: x1, y: y2, z: z2 };
    }

    function drawFrame(time) {
      ctx.clearRect(0, 0, width, height);

      mouseX += (targetMouseX - mouseX) * 0.05;
      mouseY += (targetMouseY - mouseY) * 0.05;

      const cx = width / 2;
      const cy = height / 2 - 12;
      const scale = Math.min(width, height) / 860;
      const responsiveScale = Math.max(0.62, Math.min(1.25, scale));

      // Subtle outer radial tick dial
      const dialRadius = 465 * responsiveScale;
      const dialRot = prefersReducedMotion ? 0 : time * 0.00004;
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.07)';
      ctx.lineWidth = 1;
      for (let i = 0; i < 72; i++) {
        const a = (i / 72) * Math.PI * 2 + dialRot;
        const inner = i % 6 === 0 ? dialRadius - 14 : dialRadius - 6;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
        ctx.lineTo(cx + Math.cos(a) * dialRadius, cy + Math.sin(a) * dialRadius);
        ctx.stroke();
      }
      ctx.restore();

      // Draw 3D tilted orbital rings
      rings.forEach((ring, idx) => {
        const baseRot = prefersReducedMotion ? idx * 0.9 : time * ring.speed;
        const rx = ring.tiltX + mouseY;
        const ry = ring.tiltY + mouseX;

        // Faint full ring track
        ctx.beginPath();
        const steps = 96;
        for (let i = 0; i <= steps; i++) {
          const a = (i / steps) * Math.PI * 2;
          const p3 = rotatePoint(
            Math.cos(a) * ring.radius,
            Math.sin(a) * ring.radius,
            0,
            rx,
            ry
          );
          const pt = project3D(p3.x, p3.y, p3.z, cx, cy, responsiveScale);
          if (i === 0) ctx.moveTo(pt.x, pt.y);
          else ctx.lineTo(pt.x, pt.y);
        }
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
        ctx.lineWidth = 1;
        ctx.stroke();

        // Glowing colored arc segments
        const arcSpan = 0.95;
        for (let k = 0; k < ring.arcs; k++) {
          const startA = baseRot + (k * Math.PI * 2) / ring.arcs;
          ctx.beginPath();
          const segSteps = 28;
          for (let s = 0; s <= segSteps; s++) {
            const a = startA + (s / segSteps) * arcSpan;
            const p3 = rotatePoint(
              Math.cos(a) * ring.radius,
              Math.sin(a) * ring.radius,
              0,
              rx,
              ry
            );
            const pt = project3D(p3.x, p3.y, p3.z, cx, cy, responsiveScale);
            if (s === 0) ctx.moveTo(pt.x, pt.y);
            else ctx.lineTo(pt.x, pt.y);
          }
          ctx.save();
          ctx.strokeStyle = ring.color;
          ctx.globalAlpha = 0.55;
          ctx.lineWidth = ring.width;
          ctx.shadowColor = ring.color;
          ctx.shadowBlur = 14;
          ctx.stroke();
          ctx.restore();
        }
      });

      // Orbiting algorithmic node badges
      nodes.forEach((node) => {
        const ring = rings[node.ringIdx];
        const a = node.angle + (prefersReducedMotion ? 0 : time * ring.speed * 1.35);
        const p3 = rotatePoint(
          Math.cos(a) * ring.radius,
          Math.sin(a) * ring.radius,
          0,
          ring.tiltX + mouseY,
          ring.tiltY + mouseX
        );
        const pt = project3D(p3.x, p3.y, p3.z, cx, cy, responsiveScale);

        ctx.save();
        ctx.globalAlpha = Math.max(0.25, Math.min(0.95, pt.p * 0.85));
        ctx.fillStyle = '#0c0e12';
        ctx.strokeStyle = node.color;
        ctx.lineWidth = 1.2;
        ctx.shadowColor = node.color;
        ctx.shadowBlur = 12;

        const boxSize = 28 * pt.p;
        ctx.fillRect(pt.x - boxSize / 2, pt.y - boxSize / 2, boxSize, boxSize);
        ctx.strokeRect(pt.x - boxSize / 2, pt.y - boxSize / 2, boxSize, boxSize);

        ctx.shadowBlur = 0;
        ctx.fillStyle = '#f5f7fa';
        ctx.font = `600 ${Math.round(10 * pt.p)}px "JetBrains Mono", monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(node.label, pt.x, pt.y + 0.5);
        ctx.restore();
      });

      if (!prefersReducedMotion) {
        requestAnimationFrame(drawFrame);
      }
    }

    resize();
    if (prefersReducedMotion) {
      drawFrame(0);
    } else {
      requestAnimationFrame(drawFrame);
    }
  }

  /* ========================================================================
     2. Scroll-Driven Reveal & Rule Drawing Choreography
     ======================================================================== */
  const revealTargets = document.querySelectorAll('[data-reveal], [data-draw-rule]');
  if ('IntersectionObserver' in window && !prefersReducedMotion) {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('in-view');
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.12, rootMargin: '0px 0px -40px 0px' }
    );
    revealTargets.forEach((el) => observer.observe(el));
  } else {
    revealTargets.forEach((el) => el.classList.add('in-view'));
  }

  /* ========================================================================
     3. Calibrated Scroll Ruler & Active Section Jump Nav
     ======================================================================== */
  const rulerThumb = document.getElementById('ruler-thumb');
  const rulerTicks = document.getElementById('ruler-ticks');
  const jumpLinks = Array.from(document.querySelectorAll('.jump-link'));
  const sections = jumpLinks
    .map((link) => document.getElementById(link.dataset.section))
    .filter(Boolean);

  function updateScrollUI() {
    const scrollTop = window.scrollY || document.documentElement.scrollTop;
    const docHeight = document.documentElement.scrollHeight - window.innerHeight;
    const progress = docHeight > 0 ? Math.min(1, Math.max(0, scrollTop / docHeight)) : 0;

    if (rulerThumb && rulerTicks) {
      const trackHeight = rulerTicks.clientHeight - rulerThumb.clientHeight;
      rulerThumb.style.top = `${Math.round(progress * trackHeight)}px`;
    }

    let currentId = sections[0]?.id;
    const offset = window.innerHeight * 0.35;
    for (const sec of sections) {
      if (sec.getBoundingClientRect().top <= offset) {
        currentId = sec.id;
      }
    }
    jumpLinks.forEach((link) => {
      link.classList.toggle('active', link.dataset.section === currentId);
    });
  }

  window.addEventListener('scroll', updateScrollUI, { passive: true });
  window.addEventListener('resize', updateScrollUI, { passive: true });
  updateScrollUI();

  /* ========================================================================
     4. Copy Helpers & Split CTA Dropdown
     ======================================================================== */
  function fallbackCopy(text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.focus({ preventScroll: true });
    ta.select();
    ta.setSelectionRange(0, text.length);
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch (_) {}
    document.body.removeChild(ta);
    return ok;
  }

  function writeClipboard(text) {
    // Call execCommand synchronously during the user gesture first as a reliable fallback
    // for non-HTTPS origins like http://0.0.0.0:8765 where async clipboard catches fail.
    const copiedSync = fallbackCopy(text);
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).catch(() => {
        if (!copiedSync) fallbackCopy(text);
      });
    }
  }

  function copyTextWithFeedback(text, btn, feedbackText = 'Copied ✓') {
    if (!btn.dataset.originalHtml) {
      btn.dataset.originalHtml = btn.innerHTML;
    }
    writeClipboard(text);
    btn.textContent = feedbackText;
    clearTimeout(Number(btn.dataset.copyTimer || 0));
    btn.dataset.copyTimer = String(
      setTimeout(() => {
        btn.innerHTML = btn.dataset.originalHtml;
      }, 2000)
    );
  }

  document.querySelectorAll('[data-copy-target]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = document.querySelector(btn.dataset.copyTarget);
      if (target) copyTextWithFeedback(target.textContent.trim(), btn);
    });
  });

  const heroInstallBtn = document.getElementById('copy-install-hero');
  if (heroInstallBtn) {
    heroInstallBtn.addEventListener('click', () => {
      copyTextWithFeedback(
        'git clone https://github.com/blurr-guy/leetcoach_mcp.git && cd leetcoach_mcp && python -m venv .venv && source .venv/bin/activate && pip install -e ".[dev]"',
        heroInstallBtn
      );
    });
  }

  const finalQuickstartBtn = document.getElementById('copy-quickstart-final');
  if (finalQuickstartBtn) {
    finalQuickstartBtn.addEventListener('click', () => {
      copyTextWithFeedback(
        'git clone https://github.com/blurr-guy/leetcoach_mcp.git && cd leetcoach_mcp && python -m venv .venv && source .venv/bin/activate && pip install -e ".[dev]" && python scripts/seed_catalog.py --limit 100',
        finalQuickstartBtn
      );
    });
  }

  const agentInstallBtn = document.getElementById('agent-install-btn');
  const agentModal = document.getElementById('agent-modal');
  const agentModalClose = document.getElementById('agent-modal-close');
  const agentModalCopy = document.getElementById('agent-modal-copy');
  const agentPromptText = document.getElementById('agent-prompt-text');

  function closeAgentModal() {
    if (agentModal) agentModal.hidden = true;
  }

  if (agentInstallBtn && agentModal && agentPromptText) {
    agentInstallBtn.addEventListener('click', () => {
      const prompt = agentPromptText.textContent.trim();
      copyTextWithFeedback(prompt, agentInstallBtn, 'Prompt Copied ✓');
      agentModal.hidden = false;
      if (agentModalCopy) {
        copyTextWithFeedback(prompt, agentModalCopy, 'Prompt Copied ✓');
      }
    });
  }

  if (agentModalClose) {
    agentModalClose.addEventListener('click', closeAgentModal);
  }

  if (agentModal) {
    agentModal.addEventListener('click', (e) => {
      if (e.target === agentModal) closeAgentModal();
    });
  }

  if (agentModalCopy && agentPromptText) {
    agentModalCopy.addEventListener('click', () => {
      copyTextWithFeedback(agentPromptText.textContent.trim(), agentModalCopy, 'Prompt Copied ✓');
    });
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && agentModal && !agentModal.hidden) {
      closeAgentModal();
    }
  });

  const splitToggle = document.getElementById('split-toggle');
  const splitMenu = document.getElementById('split-menu');
  if (splitToggle && splitMenu) {
    splitToggle.addEventListener('click', (e) => {
      e.stopPropagation();
      const open = splitMenu.classList.toggle('open');
      splitToggle.setAttribute('aria-expanded', String(open));
    });

    splitMenu.querySelectorAll('.split-menu-item').forEach((item) => {
      item.addEventListener('click', () => {
        const cmd = item.dataset.cmd || '';
        writeClipboard(cmd);
        const label = item.querySelector('span:first-child');
        if (label) {
          const prev = label.textContent;
          label.textContent = 'Copied command ✓';
          setTimeout(() => {
            label.textContent = prev;
            splitMenu.classList.remove('open');
            splitToggle.setAttribute('aria-expanded', 'false');
          }, 900);
        }
      });
    });

    document.addEventListener('click', () => {
      splitMenu.classList.remove('open');
      splitToggle.setAttribute('aria-expanded', 'false');
    });
  }

  /* ========================================================================
     5. Client Config Switcher & Prompt Simulator (Section 04)
     ======================================================================== */
  const clientConfigs = {
    'claude-desktop': `// ~/Library/Application Support/Claude/claude_desktop_config.json
{
  "mcpServers": {
    "leetcode-coach": {
      "command": "/ABS/PATH/.venv/bin/leetcode-coach"
    }
  }
}`,
    'claude-code': `# Register LeetCoach MCP in Claude Code CLI
claude mcp add leetcode-coach -- /ABS/PATH/.venv/bin/leetcode-coach

# Verify registration
claude mcp list`,
    cursor: `// ~/.cursor/mcp.json (or .cursor/mcp.json)
{
  "mcpServers": {
    "leetcode-coach": {
      "command": "/ABS/PATH/.venv/bin/leetcode-coach"
    }
  }
}`,
    vscode: `// .vscode/mcp.json (Copilot / Cline / Roo)
{
  "servers": {
    "leetcode-coach": {
      "type": "stdio",
      "command": "/ABS/PATH/.venv/bin/leetcode-coach"
    }
  }
}`,
    http: `# 1. Start Streamable HTTP mode
source .venv/bin/activate
LEETCOACH_TRANSPORT=http LEETCOACH_PORT=8000 leetcode-coach

# 2. Expose locally via ngrok
ngrok http 8000
# Paste https://<id>.ngrok-free.app/mcp into Claude Web / ChatGPT`,
  };

  const configCodeEl = document.getElementById('client-config-code');
  const tabBtns = document.querySelectorAll('.tab-btn');

  function setClientTab(key) {
    tabBtns.forEach((b) => b.classList.toggle('active', b.dataset.client === key));
    if (configCodeEl && clientConfigs[key]) {
      configCodeEl.textContent = clientConfigs[key];
    }
  }

  tabBtns.forEach((btn) => {
    btn.addEventListener('click', () => setClientTab(btn.dataset.client));
  });
  setClientTab('claude-desktop');

  const promptSamples = [
    `→ tool: recommend_problem({ topic: "Array", difficulty: "Medium", exclude_solved: true })

{
  "picks": [
    {
      "id": 238,
      "title": "Product of Array Except Self",
      "difficulty": "Medium",
      "rationale": "Matches Array filter; unattempted; reinforces prefix/suffix pattern."
    }
  ]
}`,
    `→ tool: log_attempt({ problem_id: 1, outcome: "solved", time_taken_minutes: 20 })

{
  "recorded": true,
  "problem": "Two Sum",
  "outcome": "solved",
  "time_taken_minutes": 20,
  "streak_days": 8
}`,
    `→ tool: analyze_performance({ window: "30d" })

{
  "window": "30d",
  "total_attempts": 34,
  "solve_rate": 0.735,
  "weak_topics": ["Dynamic Programming", "Graph"],
  "persisted": true
}`,
    `→ tool: generate_prep_plan({ role: "backend", weeks: 4, hours_per_day: 1.0 })

{
  "role": "backend",
  "duration_weeks": 4,
  "review_cadence": "spaced_repetition_every_7d",
  "week_1_focus": ["Arrays & Hashing", "Sliding Window", "Trees"]
}`,
  ];

  const promptOutputEl = document.getElementById('prompt-output-code');
  const promptBtns = document.querySelectorAll('.prompt-btn');

  function setPromptSample(idx) {
    promptBtns.forEach((b) => b.classList.toggle('active', b.dataset.prompt === String(idx)));
    if (promptOutputEl && promptSamples[idx]) {
      promptOutputEl.textContent = promptSamples[idx];
    }
  }

  promptBtns.forEach((btn) => {
    btn.addEventListener('click', () => setPromptSample(Number(btn.dataset.prompt)));
  });
  setPromptSample(0);
})();
