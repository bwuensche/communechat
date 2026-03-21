/**
 * GenUI SVG Showcase — sends showcase messages with animated SVG blocks
 * to demonstrate Commune's SVG rendering capabilities.
 *
 * Usage: bun scripts/showcase-genui-svg.ts [demo_number]
 *   No args = send all demos
 *   1-9     = send specific demo
 */

const TOKEN = (await Bun.file("/tmp/commune-api-token.txt").text()).trim();
const API = "http://localhost:3000/api/v1";
const CHANNEL_ID = "4de2619f-4e2d-4e1e-93f0-b35ab0d48f86";

async function sendMessage(
  content: string,
  components: object,
): Promise<string> {
  const res = await fetch(`${API}/channels/${CHANNEL_ID}/messages`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ content, components }),
  });
  const data = (await res.json()) as any;
  if (!res.ok) {
    console.error(`  Error: ${JSON.stringify(data)}`);
    return "";
  }
  return data.message?.id ?? "";
}

async function updateMessage(
  messageId: string,
  content: string,
  components: object,
): Promise<void> {
  const res = await fetch(
    `${API}/channels/${CHANNEL_ID}/messages/${messageId}`,
    {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ content, components }),
    },
  );
  if (!res.ok) {
    const data = await res.json();
    console.error(`  Update error: ${JSON.stringify(data)}`);
  }
}

// ═══════════════════════════════════════════════════════════════════════
// DEMO 1: CI/CD Pipeline
// ═══════════════════════════════════════════════════════════════════════

async function demo1_cicd() {
  console.log("1. CI/CD Pipeline...");

  const svg = `<svg viewBox="0 0 720 180" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="bgGrad" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#0f172a"/>
        <stop offset="100%" stop-color="#1e293b"/>
      </linearGradient>
      <filter id="glow">
        <feGaussianBlur stdDeviation="3" result="blur"/>
        <feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge>
      </filter>
      <style>
        @keyframes pulse { 0%,100% { r: 28; } 50% { r: 31; } }
        @keyframes flow { from { stroke-dashoffset: 20; } to { stroke-dashoffset: 0; } }
        @keyframes urgentPulse { 0%,100% { r: 26; opacity: 0.8; } 50% { r: 31; opacity: 1; } }
        .stage-done { fill: #065f46; stroke: #10b981; }
        .stage-active { fill: #78350f; stroke: #f59e0b; }
        .stage-label { fill: #ecfdf5; font-family: system-ui; font-size: 11px; font-weight: 600; }
        .stage-meta { font-family: monospace; font-size: 9px; }
        .connector { stroke-width: 2; stroke-dasharray: 6 4; }
        .info-box { fill: #1e293b; stroke: #334155; stroke-width: 1; }
        .info-text { fill: #94a3b8; font-family: system-ui; font-size: 9px; }
      </style>
    </defs>
    <rect width="720" height="180" rx="12" fill="url(#bgGrad)"/>

    <!-- Build -->
    <g transform="translate(60,90)">
      <circle class="stage-done" r="28" stroke-width="2" filter="url(#glow)" style="animation: pulse 2s ease-in-out infinite"/>
      <text class="stage-label" y="5" text-anchor="middle">Build</text>
      <text class="stage-meta" y="50" text-anchor="middle" fill="#6ee7b7">2m 14s</text>
    </g>
    <line x1="88" y1="90" x2="172" y2="90" class="connector" stroke="#10b981" style="animation: flow 1s linear infinite"/>

    <!-- Test -->
    <g transform="translate(200,90)">
      <circle class="stage-done" r="28" stroke-width="2" filter="url(#glow)" style="animation: pulse 2s ease-in-out infinite 0.3s"/>
      <text class="stage-label" y="5" text-anchor="middle">Test</text>
      <text class="stage-meta" y="50" text-anchor="middle" fill="#6ee7b7">847/847</text>
    </g>
    <line x1="228" y1="90" x2="312" y2="90" class="connector" stroke="#10b981" style="animation: flow 1s linear infinite"/>

    <!-- Stage -->
    <g transform="translate(340,90)">
      <circle class="stage-done" r="28" stroke-width="2" filter="url(#glow)" style="animation: pulse 2s ease-in-out infinite 0.6s"/>
      <text class="stage-label" y="5" text-anchor="middle">Stage</text>
      <text class="stage-meta" y="50" text-anchor="middle" fill="#6ee7b7">healthy</text>
    </g>
    <line x1="368" y1="90" x2="452" y2="90" class="connector" stroke="#f59e0b" style="animation: flow 0.6s linear infinite"/>

    <!-- Prod (deploying) -->
    <g transform="translate(480,90)">
      <circle class="stage-active" r="28" stroke-width="2" style="animation: urgentPulse 0.8s ease-in-out infinite"/>
      <text y="5" text-anchor="middle" fill="#fef3c7" font-family="system-ui" font-size="11" font-weight="600">Prod</text>
      <text class="stage-meta" y="50" text-anchor="middle" fill="#fcd34d">deploying...</text>
    </g>

    <!-- Info panel -->
    <rect class="info-box" x="580" y="35" width="120" height="24" rx="4"/>
    <text class="info-text" x="640" y="51" text-anchor="middle">main @ a3f8c2d</text>
    <rect class="info-box" x="580" y="67" width="120" height="24" rx="4"/>
    <text class="info-text" x="640" y="83" text-anchor="middle">v2.4.1-rc.3</text>
    <rect x="580" y="99" width="120" height="24" rx="4" fill="#164e63" stroke="#06b6d4" stroke-width="1"/>
    <text x="640" y="115" text-anchor="middle" fill="#67e8f9" font-family="system-ui" font-size="9">ETA: ~45s</text>
  </svg>`;

  await sendMessage("CI/CD Pipeline Status", {
    container: { variant: "default" },
    blocks: [
      {
        type: "text",
        text: "## \u{1F680} Deploy Pipeline — `api-gateway` v2.4.1\n\nAll stages passing. Production deployment in progress.",
      },
      {
        type: "svg",
        content: svg,
        alt: "CI/CD pipeline showing Build, Test, Stage completed and Prod deploying",
        maxHeight: "220px",
      },
      {
        type: "progress",
        label: "Test Coverage",
        value: 94,
        status: "847/847 passed \u{2022} 94.2% coverage",
        variant: "success",
      },
      {
        type: "badge-group",
        badges: [
          { label: "api-gateway", color: "#10b981" },
          { label: "auth-service", color: "#10b981" },
          { label: "user-service", color: "#06b6d4" },
          { label: "notification-svc", color: "#8b5cf6" },
        ],
      },
      { type: "separator" },
      {
        type: "actions",
        elements: [
          {
            type: "button",
            label: "Deploy to Prod",
            action: "deploy-prod",
            style: "success",
            trustCue: "This deploys to production immediately",
          },
          {
            type: "button",
            label: "Rollback",
            action: "rollback",
            style: "danger",
          },
          {
            type: "button",
            label: "View Logs",
            action: "view-logs",
            style: "secondary",
          },
        ],
      },
    ],
  });
}

// ═══════════════════════════════════════════════════════════════════════
// DEMO 2: Incident Cascade Timeline
// ═══════════════════════════════════════════════════════════════════════

async function demo2_incident() {
  console.log("2. Incident Cascade Timeline...");

  const svg = `<svg viewBox="0 0 700 220" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <style>
        @keyframes ripple { 0% { r: 8; opacity: 1; } 100% { r: 24; opacity: 0; } }
        @keyframes fadeInNode { from { opacity: 0; transform: scale(0.5); } to { opacity: 1; transform: scale(1); } }
        @keyframes dashFlow { from { stroke-dashoffset: 16; } to { stroke-dashoffset: 0; } }
        @keyframes statusPulse { 0%,100% { opacity: 0.6; } 50% { opacity: 1; } }
        .node-down { fill: #7f1d1d; stroke: #ef4444; stroke-width: 2; }
        .node-degraded { fill: #78350f; stroke: #f59e0b; stroke-width: 2; }
        .node-label { font-family: system-ui; font-size: 10px; font-weight: 600; fill: #fef2f2; }
        .cascade-arrow { stroke: #ef4444; stroke-width: 1.5; stroke-dasharray: 4 3; fill: none; marker-end: url(#arrowRed); }
      </style>
      <marker id="arrowRed" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
        <path d="M 0 0 L 10 5 L 0 10 z" fill="#ef4444"/>
      </marker>
    </defs>
    <rect width="700" height="220" rx="12" fill="#0f172a"/>

    <!-- Timeline base -->
    <line x1="30" y1="110" x2="670" y2="110" stroke="#1e293b" stroke-width="2"/>

    <!-- Root cause: DB Pool -->
    <g transform="translate(100,110)" style="animation: fadeInNode 0.5s ease-out">
      <circle r="8" fill="#ef4444" opacity="0.3" style="animation: ripple 1.5s ease-out infinite"/>
      <circle class="node-down" r="22"/>
      <text class="node-label" y="4" text-anchor="middle">DB</text>
      <text y="-30" text-anchor="middle" fill="#fca5a5" font-family="system-ui" font-size="8">Pool Exhausted</text>
      <text y="40" text-anchor="middle" fill="#ef4444" font-family="monospace" font-size="8" style="animation: statusPulse 1s infinite">DOWN</text>
    </g>

    <!-- Arrow: DB → Auth -->
    <path d="M 122 100 C 160 70, 200 70, 238 100" class="cascade-arrow" style="animation: dashFlow 0.8s linear infinite"/>

    <!-- Auth Service -->
    <g transform="translate(260,90)" style="animation: fadeInNode 0.5s ease-out 0.3s both">
      <circle class="node-down" r="18"/>
      <text class="node-label" y="4" text-anchor="middle" font-size="9">Auth</text>
      <text y="28" text-anchor="middle" fill="#ef4444" font-family="monospace" font-size="8" style="animation: statusPulse 1s infinite 0.2s">DOWN</text>
    </g>

    <!-- Arrow: Auth → API Gateway -->
    <path d="M 278 80 C 310 55, 350 55, 378 80" class="cascade-arrow" style="animation: dashFlow 0.8s linear infinite 0.3s"/>

    <!-- API Gateway -->
    <g transform="translate(400,70)" style="animation: fadeInNode 0.5s ease-out 0.6s both">
      <circle class="node-degraded" r="18"/>
      <text y="4" text-anchor="middle" fill="#fef3c7" font-family="system-ui" font-size="9" font-weight="600">API</text>
      <text y="28" text-anchor="middle" fill="#f59e0b" font-family="monospace" font-size="8" style="animation: statusPulse 1.2s infinite 0.4s">DEGRADED</text>
    </g>

    <!-- Arrow: API → Frontend -->
    <path d="M 418 62 C 450 40, 490 40, 518 62" class="cascade-arrow" style="animation: dashFlow 0.8s linear infinite 0.6s"/>

    <!-- Frontend -->
    <g transform="translate(540,55)" style="animation: fadeInNode 0.5s ease-out 0.9s both">
      <circle class="node-degraded" r="18"/>
      <text y="4" text-anchor="middle" fill="#fef3c7" font-family="system-ui" font-size="9" font-weight="600">Web</text>
      <text y="28" text-anchor="middle" fill="#f59e0b" font-family="monospace" font-size="8">502 errors</text>
    </g>

    <!-- Arrow: DB → Cache (downward) -->
    <path d="M 110 132 C 130 165, 180 175, 220 155" class="cascade-arrow" style="animation: dashFlow 0.8s linear infinite 0.2s"/>

    <!-- Cache -->
    <g transform="translate(240,150)" style="animation: fadeInNode 0.5s ease-out 0.4s both">
      <circle class="node-degraded" r="16"/>
      <text y="4" text-anchor="middle" fill="#fef3c7" font-family="system-ui" font-size="9" font-weight="600">Cache</text>
      <text y="26" text-anchor="middle" fill="#f59e0b" font-family="monospace" font-size="7">miss rate 94%</text>
    </g>

    <!-- Timeline labels -->
    <text x="100" y="200" text-anchor="middle" fill="#475569" font-family="monospace" font-size="8">14:23:01</text>
    <text x="260" y="200" text-anchor="middle" fill="#475569" font-family="monospace" font-size="8">14:23:08</text>
    <text x="400" y="200" text-anchor="middle" fill="#475569" font-family="monospace" font-size="8">14:23:15</text>
    <text x="540" y="200" text-anchor="middle" fill="#475569" font-family="monospace" font-size="8">14:23:22</text>
  </svg>`;

  await sendMessage("Incident Alert", {
    container: { variant: "error" },
    blocks: [
      {
        type: "alert",
        severity: "error",
        title: "P1 Incident \u{2014} Database Connection Pool Exhausted",
        text: "Root cause: PostgreSQL connection pool saturated at 100/100 connections. Cascade failure affecting Auth, API Gateway, and Frontend.",
      },
      {
        type: "svg",
        content: svg,
        alt: "Incident cascade timeline showing failure propagation from DB to downstream services",
        maxHeight: "260px",
      },
      {
        type: "accordion",
        sections: [
          {
            title: "\u{1F534} Database \u{2014} DOWN",
            content:
              '**Error:** `FATAL: too many connections for role "app_user"`\n**Pool:** 100/100 active, 247 queued\n**Duration:** 4m 12s\n**Impact:** All queries failing',
          },
          {
            title: "\u{1F534} Auth Service \u{2014} DOWN",
            content:
              "**Error:** `ECONNREFUSED` on token validation\n**Error rate:** 100%\n**Impact:** No new sessions, existing sessions degraded",
          },
          {
            title: "\u{1F7E0} API Gateway \u{2014} DEGRADED",
            content:
              "**Status:** Returning 502 for authenticated routes\n**Error rate:** 78%\n**Healthy routes:** /health, /status (no auth required)",
          },
          {
            title: "\u{1F7E0} Frontend \u{2014} DEGRADED",
            content:
              "**Status:** Login broken, cached pages serving stale data\n**User reports:** 12 tickets in last 3 minutes",
          },
        ],
      },
      { type: "separator" },
      {
        type: "actions",
        elements: [
          {
            type: "button",
            label: "Acknowledge",
            action: "ack-incident",
            style: "primary",
          },
          {
            type: "button",
            label: "Escalate to SRE",
            action: "escalate",
            style: "danger",
          },
          {
            type: "button",
            label: "Run Playbook",
            action: "run-playbook",
            style: "secondary",
          },
        ],
      },
    ],
  });
}

// ═══════════════════════════════════════════════════════════════════════
// DEMO 3: Procedural Art
// ═══════════════════════════════════════════════════════════════════════

async function demo3_art() {
  console.log("3. Procedural Art...");

  const svg = `<svg viewBox="0 0 600 400" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <style>
        @keyframes orbit1 { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
        @keyframes orbit2 { from { transform: rotate(360deg); } to { transform: rotate(0deg); } }
        @keyframes breathe { 0%,100% { opacity: 0.3; } 50% { opacity: 0.8; } }
        @keyframes colorShift1 { 0% { stop-color: #06b6d4; } 33% { stop-color: #8b5cf6; } 66% { stop-color: #ec4899; } 100% { stop-color: #06b6d4; } }
        @keyframes colorShift2 { 0% { stop-color: #f59e0b; } 33% { stop-color: #10b981; } 66% { stop-color: #3b82f6; } 100% { stop-color: #f59e0b; } }
        @keyframes fadeOrbit { 0%,100% { opacity: 0.15; } 50% { opacity: 0.5; } }
      </style>
      <linearGradient id="artGrad1" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%"><animate attributeName="stop-color" values="#06b6d4;#8b5cf6;#ec4899;#06b6d4" dur="8s" repeatCount="indefinite"/></stop>
        <stop offset="100%"><animate attributeName="stop-color" values="#f59e0b;#10b981;#3b82f6;#f59e0b" dur="8s" repeatCount="indefinite"/></stop>
      </linearGradient>
      <radialGradient id="coreGlow" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#818cf8" stop-opacity="0.6"/>
        <stop offset="100%" stop-color="#818cf8" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="600" height="400" fill="#020617"/>

    <!-- Core glow -->
    <circle cx="300" cy="200" r="80" fill="url(#coreGlow)" style="animation: breathe 4s ease-in-out infinite"/>

    <!-- Orbital rings -->
    <g transform="translate(300,200)">
      <!-- Ring 1 -->
      <g style="animation: orbit1 12s linear infinite">
        <ellipse rx="120" ry="50" fill="none" stroke="url(#artGrad1)" stroke-width="1" transform="rotate(-15)" style="animation: fadeOrbit 6s ease-in-out infinite"/>
        <circle cx="120" cy="0" r="4" fill="#06b6d4" transform="rotate(-15)"/>
        <circle cx="-120" cy="0" r="3" fill="#8b5cf6" transform="rotate(-15)" opacity="0.7"/>
      </g>

      <!-- Ring 2 -->
      <g style="animation: orbit2 18s linear infinite">
        <ellipse rx="160" ry="70" fill="none" stroke="url(#artGrad1)" stroke-width="0.8" transform="rotate(30)" style="animation: fadeOrbit 8s ease-in-out infinite 1s"/>
        <circle cx="0" cy="70" r="5" fill="#ec4899" transform="rotate(30)"/>
        <circle cx="160" cy="0" r="3" fill="#f59e0b" transform="rotate(30)" opacity="0.6"/>
      </g>

      <!-- Ring 3 -->
      <g style="animation: orbit1 25s linear infinite">
        <ellipse rx="200" ry="90" fill="none" stroke="url(#artGrad1)" stroke-width="0.5" transform="rotate(-45)" style="animation: fadeOrbit 10s ease-in-out infinite 2s"/>
        <circle cx="200" cy="0" r="3" fill="#10b981" transform="rotate(-45)"/>
        <circle cx="-200" cy="0" r="2" fill="#f97316" transform="rotate(-45)" opacity="0.5"/>
        <circle cx="0" cy="90" r="2.5" fill="#6366f1" transform="rotate(-45)" opacity="0.6"/>
      </g>

      <!-- Ring 4 -->
      <g style="animation: orbit2 35s linear infinite">
        <ellipse rx="240" ry="110" fill="none" stroke="url(#artGrad1)" stroke-width="0.3" transform="rotate(60)" style="animation: fadeOrbit 12s ease-in-out infinite 3s"/>
        <circle cx="240" cy="0" r="2" fill="#a78bfa" transform="rotate(60)" opacity="0.4"/>
      </g>

      <!-- Center element -->
      <circle r="12" fill="none" stroke="url(#artGrad1)" stroke-width="2" style="animation: breathe 3s ease-in-out infinite"/>
      <circle r="4" fill="#e2e8f0"/>
    </g>

    <!-- Star field -->
    <circle cx="50" cy="40" r="1" fill="#e2e8f0" opacity="0.4" style="animation: breathe 3s infinite 0.5s"/>
    <circle cx="520" cy="60" r="1.2" fill="#e2e8f0" opacity="0.3" style="animation: breathe 4s infinite 1s"/>
    <circle cx="150" cy="350" r="0.8" fill="#e2e8f0" opacity="0.5" style="animation: breathe 2.5s infinite"/>
    <circle cx="480" cy="320" r="1" fill="#e2e8f0" opacity="0.4" style="animation: breathe 3.5s infinite 2s"/>
    <circle cx="70" cy="250" r="0.6" fill="#e2e8f0" opacity="0.3" style="animation: breathe 5s infinite 1.5s"/>
    <circle cx="550" cy="180" r="0.9" fill="#e2e8f0" opacity="0.35" style="animation: breathe 4.5s infinite 0.8s"/>
  </svg>`;

  await sendMessage("Generative Art", {
    blocks: [
      {
        type: "text",
        text: "*Concentric orbital paths with phase-shifted harmonics* \u{2014} inspired by today's weather in Behr\u{00ED}ngersdorf: overcast, 12\u{00B0}C, gentle wind from the west.",
      },
      {
        type: "svg",
        content: svg,
        alt: "Procedurally generated orbital art with color-shifting gradients and animated celestial bodies",
        maxHeight: "440px",
      },
      {
        type: "actions",
        elements: [
          {
            type: "button",
            label: "\u{1F504} Regenerate",
            action: "art-regen",
            style: "primary",
          },
          {
            type: "button-group",
            action: "art-remix",
            options: [
              { label: "Warmer", value: "warmer" },
              { label: "Cooler", value: "cooler" },
              { label: "Chaotic", value: "chaotic" },
              { label: "Calmer", value: "calmer" },
            ],
          },
          {
            type: "button",
            label: "Save to Gallery",
            action: "art-save",
            style: "secondary",
          },
        ],
      },
    ],
  });
}

// ═══════════════════════════════════════════════════════════════════════
// DEMO 4: Network Topology Health Map
// ═══════════════════════════════════════════════════════════════════════

async function demo4_network() {
  console.log("4. Network Topology...");

  const svg = `<svg viewBox="0 0 700 340" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <style>
        @keyframes healthyPulse { 0%,100% { r: 6; opacity: 0.8; } 50% { r: 8; opacity: 1; } }
        @keyframes degradedPulse { 0%,100% { r: 5; opacity: 0.6; } 50% { r: 9; opacity: 1; } }
        @keyframes trafficFlow { from { stroke-dashoffset: 16; } to { stroke-dashoffset: 0; } }
        @keyframes trafficFlowSlow { from { stroke-dashoffset: 16; } to { stroke-dashoffset: 0; } }
        .node-bg { fill: #1e293b; stroke: #334155; stroke-width: 1.5; }
        .node-label { font-family: system-ui; font-size: 10px; font-weight: 600; fill: #e2e8f0; }
        .node-sublabel { font-family: monospace; font-size: 8px; fill: #64748b; }
        .traffic-line { stroke-dasharray: 8 8; fill: none; }
        .traffic-healthy { stroke: #10b981; stroke-width: 2; }
        .traffic-degraded { stroke: #f59e0b; stroke-width: 1.5; }
        .section-label { font-family: system-ui; font-size: 9px; font-weight: 600; fill: #475569; letter-spacing: 1px; }
      </style>
    </defs>
    <rect width="700" height="340" rx="12" fill="#0f172a"/>

    <!-- Section labels -->
    <text class="section-label" x="20" y="30">LOAD BALANCERS</text>
    <text class="section-label" x="20" y="140">APPLICATION</text>
    <text class="section-label" x="20" y="255">DATA LAYER</text>

    <!-- Load Balancer -->
    <g transform="translate(350,55)">
      <rect class="node-bg" x="-55" y="-20" width="110" height="40" rx="6"/>
      <text class="node-label" y="4" text-anchor="middle">Load Balancer</text>
      <circle cx="45" cy="-10" r="6" fill="#065f46" style="animation: healthyPulse 2s ease-in-out infinite"/>
      <text class="node-sublabel" x="0" y="32" text-anchor="middle">1.2k req/s</text>
    </g>

    <!-- Traffic: LB → App servers -->
    <line x1="300" y1="75" x2="180" y2="155" class="traffic-line traffic-healthy" style="animation: trafficFlow 0.8s linear infinite"/>
    <line x1="350" y1="75" x2="350" y2="155" class="traffic-line traffic-healthy" style="animation: trafficFlow 0.8s linear infinite 0.2s"/>
    <line x1="400" y1="75" x2="520" y2="155" class="traffic-line traffic-degraded" style="animation: trafficFlowSlow 1.2s linear infinite"/>

    <!-- App Server 1 -->
    <g transform="translate(180,175)">
      <rect class="node-bg" x="-50" y="-20" width="100" height="40" rx="6"/>
      <text class="node-label" y="4" text-anchor="middle">app-01</text>
      <circle cx="38" cy="-10" r="6" fill="#065f46" style="animation: healthyPulse 2s ease-in-out infinite 0.3s"/>
      <text class="node-sublabel" x="0" y="32" text-anchor="middle">CPU 34% \u{2022} 42ms</text>
    </g>

    <!-- App Server 2 -->
    <g transform="translate(350,175)">
      <rect class="node-bg" x="-50" y="-20" width="100" height="40" rx="6"/>
      <text class="node-label" y="4" text-anchor="middle">app-02</text>
      <circle cx="38" cy="-10" r="6" fill="#065f46" style="animation: healthyPulse 2s ease-in-out infinite 0.6s"/>
      <text class="node-sublabel" x="0" y="32" text-anchor="middle">CPU 28% \u{2022} 38ms</text>
    </g>

    <!-- App Server 3 (degraded) -->
    <g transform="translate(520,175)">
      <rect x="-50" y="-20" width="100" height="40" rx="6" fill="#1e293b" stroke="#f59e0b" stroke-width="1.5"/>
      <text class="node-label" y="4" text-anchor="middle">app-03</text>
      <circle cx="38" cy="-10" r="6" fill="#78350f" stroke="#f59e0b" stroke-width="1" style="animation: degradedPulse 0.8s ease-in-out infinite"/>
      <text x="0" y="32" text-anchor="middle" fill="#f59e0b" font-family="monospace" font-size="8">CPU 89% \u{2022} 340ms</text>
    </g>

    <!-- Traffic: App → DB -->
    <line x1="180" y1="195" x2="260" y2="275" class="traffic-line traffic-healthy" style="animation: trafficFlow 0.8s linear infinite 0.4s"/>
    <line x1="350" y1="195" x2="260" y2="275" class="traffic-line traffic-healthy" style="animation: trafficFlow 0.8s linear infinite 0.5s"/>
    <line x1="350" y1="195" x2="440" y2="275" class="traffic-line traffic-healthy" style="animation: trafficFlow 0.8s linear infinite 0.3s"/>
    <line x1="520" y1="195" x2="440" y2="275" class="traffic-line traffic-degraded" style="animation: trafficFlowSlow 1.2s linear infinite 0.2s"/>

    <!-- PostgreSQL -->
    <g transform="translate(260,295)">
      <rect class="node-bg" x="-50" y="-20" width="100" height="40" rx="6"/>
      <text class="node-label" y="4" text-anchor="middle">PostgreSQL</text>
      <circle cx="38" cy="-10" r="6" fill="#065f46" style="animation: healthyPulse 2s ease-in-out infinite 1s"/>
      <text class="node-sublabel" x="0" y="32" text-anchor="middle">48/100 conn</text>
    </g>

    <!-- Redis -->
    <g transform="translate(440,295)">
      <rect class="node-bg" x="-50" y="-20" width="100" height="40" rx="6"/>
      <text class="node-label" y="4" text-anchor="middle">Redis</text>
      <circle cx="38" cy="-10" r="6" fill="#065f46" style="animation: healthyPulse 2s ease-in-out infinite 1.2s"/>
      <text class="node-sublabel" x="0" y="32" text-anchor="middle">hit rate 97%</text>
    </g>
  </svg>`;

  await sendMessage("Infrastructure Status", {
    blocks: [
      {
        type: "text",
        text: "## Network Topology \u{2014} Real-Time Health\n\nAll systems operational. `app-03` showing elevated latency.",
      },
      {
        type: "svg",
        content: svg,
        alt: "Network topology showing load balancer, 3 app servers, PostgreSQL and Redis with health indicators",
        maxHeight: "380px",
      },
      {
        type: "table",
        headers: ["Node", "Status", "Latency", "CPU", "Error Rate"],
        rows: [
          ["Load Balancer", "\u{1F7E2} Healthy", "2ms", "12%", "0.01%"],
          ["app-01", "\u{1F7E2} Healthy", "42ms", "34%", "0.02%"],
          ["app-02", "\u{1F7E2} Healthy", "38ms", "28%", "0.01%"],
          ["app-03", "\u{1F7E1} Elevated", "340ms", "89%", "2.4%"],
          ["PostgreSQL", "\u{1F7E2} Healthy", "8ms", "45%", "0%"],
          ["Redis", "\u{1F7E2} Healthy", "1ms", "18%", "0%"],
        ],
      },
      {
        type: "badge-group",
        badges: [
          { label: "5 Healthy", color: "#10b981" },
          { label: "1 Degraded", color: "#f59e0b" },
          { label: "0 Down", color: "#6b7280" },
        ],
      },
      {
        type: "actions",
        elements: [
          {
            type: "button",
            label: "Scale Up",
            action: "scale-up",
            style: "primary",
          },
          {
            type: "button",
            label: "Restart Node",
            action: "restart-node",
            style: "danger",
          },
          {
            type: "button",
            label: "View Logs",
            action: "view-all-logs",
            style: "secondary",
          },
        ],
      },
    ],
  });
}

// ═══════════════════════════════════════════════════════════════════════
// DEMO 5: A/B Test Convergence Dashboard
// ═══════════════════════════════════════════════════════════════════════

async function demo5_abtest() {
  console.log("5. A/B Test Convergence...");

  const svg = `<svg viewBox="0 0 680 260" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <style>
        @keyframes barGrowA { from { width: 0; } to { width: 340; } }
        @keyframes barGrowB { from { width: 0; } to { width: 290; } }
        @keyframes ciNarrow { 0% { opacity: 0.15; } 100% { opacity: 0.35; } }
        @keyframes fadeIn { from { opacity: 0; } to { opacity: 1; } }
        .axis-label { font-family: system-ui; font-size: 10px; fill: #94a3b8; }
        .bar-label { font-family: system-ui; font-size: 11px; font-weight: 600; fill: #e2e8f0; }
        .stat-label { font-family: monospace; font-size: 9px; fill: #cbd5e1; }
        .pct-label { font-family: system-ui; font-size: 13px; font-weight: 700; }
      </style>
    </defs>
    <rect width="680" height="260" rx="12" fill="#0f172a"/>

    <!-- Title -->
    <text x="340" y="30" text-anchor="middle" fill="#e2e8f0" font-family="system-ui" font-size="13" font-weight="600">Checkout Flow A/B Test \u{2014} Conversion Rate</text>

    <!-- Variant A -->
    <text class="bar-label" x="30" y="75">Variant A</text>
    <text class="stat-label" x="30" y="90">(simplified checkout)</text>
    <rect x="140" y="62" width="340" height="32" rx="4" fill="#065f46" style="animation: barGrowA 1.5s ease-out both"/>
    <rect x="140" y="58" width="380" height="40" rx="6" fill="#10b981" opacity="0.15" style="animation: ciNarrow 3s ease-in-out infinite alternate"/>
    <text class="pct-label" x="490" y="84" fill="#6ee7b7">18.4%</text>
    <text class="stat-label" x="545" y="84" fill="#6ee7b7">\u{2191}14.8%</text>

    <!-- Variant B (control) -->
    <text class="bar-label" x="30" y="140">Control B</text>
    <text class="stat-label" x="30" y="155">(current flow)</text>
    <rect x="140" y="127" width="290" height="32" rx="4" fill="#1e3a5f" style="animation: barGrowB 1.5s ease-out 0.3s both"/>
    <rect x="140" y="123" width="320" height="40" rx="6" fill="#3b82f6" opacity="0.15" style="animation: ciNarrow 3s ease-in-out infinite alternate 1s"/>
    <text class="pct-label" x="440" y="149" fill="#93c5fd">16.0%</text>
    <text class="stat-label" x="496" y="149" fill="#64748b">baseline</text>

    <!-- Confidence interval visualization -->
    <line x1="140" y1="190" x2="620" y2="190" stroke="#1e293b" stroke-width="1"/>
    <text class="axis-label" x="140" y="208">0%</text>
    <text class="axis-label" x="365" y="208">10%</text>
    <text class="axis-label" x="600" y="208">20%</text>

    <!-- Sample info -->
    <g transform="translate(30,230)" style="animation: fadeIn 1s ease-out 1s both">
      <rect width="180" height="22" rx="4" fill="#1e293b" stroke="#334155" stroke-width="1"/>
      <text x="90" y="15" text-anchor="middle" fill="#94a3b8" font-family="monospace" font-size="9">n=12,847 \u{2022} 7 days running</text>
    </g>
    <g transform="translate(230,230)" style="animation: fadeIn 1s ease-out 1.2s both">
      <rect width="140" height="22" rx="4" fill="#065f46" stroke="#10b981" stroke-width="1"/>
      <text x="70" y="15" text-anchor="middle" fill="#6ee7b7" font-family="system-ui" font-size="9" font-weight="600">p=0.003 \u{2022} 95% CI</text>
    </g>
    <g transform="translate(390,230)" style="animation: fadeIn 1s ease-out 1.4s both">
      <rect width="120" height="22" rx="4" fill="#1e293b" stroke="#334155" stroke-width="1"/>
      <text x="60" y="15" text-anchor="middle" fill="#94a3b8" font-family="monospace" font-size="9">power: 94%</text>
    </g>
  </svg>`;

  await sendMessage("A/B Test Results", {
    blocks: [
      {
        type: "text",
        text: "## \u{1F4CA} Experiment: Simplified Checkout Flow\n\nVariant A shows a statistically significant improvement over control.",
      },
      {
        type: "svg",
        content: svg,
        alt: "A/B test bar chart showing Variant A at 18.4% vs Control B at 16.0% conversion rate",
        maxHeight: "300px",
      },
      {
        type: "table",
        headers: ["Variant", "Visitors", "Conversions", "Rate", "Lift"],
        striped: true,
        rows: [
          ["A (simplified)", "6,423", "1,182", "18.4%", "+14.8%"],
          ["B (control)", "6,424", "1,028", "16.0%", "\u{2014}"],
        ],
      },
      {
        type: "badge-group",
        badges: [
          { label: "p < 0.01", color: "#10b981" },
          { label: "95% CI: [+8.2%, +21.4%]", color: "#10b981" },
          { label: "12,847 samples", color: "#6b7280" },
        ],
      },
      {
        type: "card",
        title: "Recommendation",
        body: "**Variant A shows a +14.8% lift** at 99.7% confidence. The simplified checkout flow significantly reduces drop-off at the payment step. **Recommend shipping to 100% of traffic.**",
      },
      { type: "separator" },
      {
        type: "actions",
        elements: [
          {
            type: "button",
            label: "Ship Winner",
            action: "ship-winner",
            style: "success",
            trustCue: "This will roll out Variant A to all users",
          },
          {
            type: "button",
            label: "Extend 7 Days",
            action: "extend-test",
            style: "secondary",
          },
          {
            type: "button",
            label: "Archive",
            action: "archive-test",
            style: "secondary",
          },
        ],
      },
    ],
  });
}

// ═══════════════════════════════════════════════════════════════════════
// DEMO 6: Git Merge Conflict Visualizer
// ═══════════════════════════════════════════════════════════════════════

async function demo6_gitmerge() {
  console.log("6. Git Merge Conflict Visualizer...");

  const svg = `<svg viewBox="0 0 700 220" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <style>
        @keyframes commitPop { from { r: 0; opacity: 0; } to { r: 7; opacity: 1; } }
        @keyframes conflictPulse { 0%,100% { r: 9; opacity: 0.7; } 50% { r: 13; opacity: 1; } }
        @keyframes branchDraw { from { stroke-dashoffset: 600; } to { stroke-dashoffset: 0; } }
        .branch-line { fill: none; stroke-width: 2.5; stroke-dasharray: 600; }
        .commit-dot { stroke-width: 2; }
        .label { font-family: system-ui; font-size: 9px; fill: #94a3b8; }
        .branch-name { font-family: monospace; font-size: 10px; font-weight: 600; }
        .file-label { font-family: monospace; font-size: 8px; fill: #fca5a5; }
      </style>
      <marker id="arrowGreen" viewBox="0 0 8 8" refX="8" refY="4" markerWidth="5" markerHeight="5" orient="auto">
        <path d="M 0 0 L 8 4 L 0 8 z" fill="#10b981"/>
      </marker>
    </defs>
    <rect width="700" height="220" rx="12" fill="#0f172a"/>

    <!-- Main branch line -->
    <path d="M 60 130 L 640 130" class="branch-line" stroke="#10b981" style="animation: branchDraw 1.5s ease-out both"/>
    <text class="branch-name" x="60" y="155" fill="#6ee7b7">main</text>

    <!-- Feature branch line (diverges upward) -->
    <path d="M 180 130 C 200 130, 210 65, 240 65 L 520 65 C 550 65, 560 130, 580 130" class="branch-line" stroke="#a78bfa" style="animation: branchDraw 1.8s ease-out 0.3s both"/>
    <text class="branch-name" x="340" y="50" fill="#c4b5fd">feature/auth-refresh</text>

    <!-- Main branch commits -->
    <circle cx="100" cy="130" r="7" fill="#065f46" stroke="#10b981" class="commit-dot" style="animation: commitPop 0.3s ease-out 0.2s both"/>
    <text class="label" x="100" y="175" text-anchor="middle">a1b2c3</text>

    <circle cx="180" cy="130" r="7" fill="#065f46" stroke="#10b981" class="commit-dot" style="animation: commitPop 0.3s ease-out 0.5s both"/>
    <text class="label" x="180" y="175" text-anchor="middle">d4e5f6</text>
    <text class="label" x="180" y="188" text-anchor="middle" fill="#64748b">branch point</text>

    <circle cx="300" cy="130" r="7" fill="#065f46" stroke="#10b981" class="commit-dot" style="animation: commitPop 0.3s ease-out 0.8s both"/>
    <text class="label" x="300" y="175" text-anchor="middle">g7h8i9</text>
    <text class="file-label" x="300" y="188" text-anchor="middle">+rate limiting</text>

    <circle cx="420" cy="130" r="7" fill="#065f46" stroke="#10b981" class="commit-dot" style="animation: commitPop 0.3s ease-out 1.1s both"/>
    <text class="label" x="420" y="175" text-anchor="middle">j1k2l3</text>

    <!-- Feature branch commits -->
    <circle cx="280" cy="65" r="7" fill="#2e1065" stroke="#a78bfa" class="commit-dot" style="animation: commitPop 0.3s ease-out 0.7s both"/>
    <text class="label" x="280" y="95" text-anchor="middle">m4n5o6</text>

    <circle cx="400" cy="65" r="7" fill="#2e1065" stroke="#a78bfa" class="commit-dot" style="animation: commitPop 0.3s ease-out 1s both"/>
    <text class="label" x="400" y="95" text-anchor="middle">p7q8r9</text>
    <text class="file-label" x="400" y="108" text-anchor="middle">+JWT refresh</text>

    <circle cx="500" cy="65" r="7" fill="#2e1065" stroke="#a78bfa" class="commit-dot" style="animation: commitPop 0.3s ease-out 1.3s both"/>
    <text class="label" x="500" y="95" text-anchor="middle">s1t2u3</text>

    <!-- Conflict markers -->
    <circle cx="360" cy="98" r="10" fill="#7f1d1d" stroke="#ef4444" stroke-width="2" style="animation: conflictPulse 1s ease-in-out infinite 1.5s"/>
    <text x="360" y="102" text-anchor="middle" fill="#fef2f2" font-family="system-ui" font-size="8" font-weight="700">!</text>
    <text x="390" y="100" fill="#fca5a5" font-family="monospace" font-size="7">auth/middleware.ts</text>

    <!-- Merge point -->
    <circle cx="580" cy="130" r="9" fill="#1e293b" stroke="#f59e0b" stroke-width="2" style="animation: commitPop 0.3s ease-out 1.8s both"/>
    <text class="label" x="580" y="175" text-anchor="middle" fill="#fcd34d">merge?</text>

    <circle cx="640" cy="130" r="7" fill="#1e293b" stroke="#334155" class="commit-dot" style="animation: commitPop 0.3s ease-out 2s both"/>
    <text class="label" x="640" y="175" text-anchor="middle" fill="#475569">HEAD</text>
  </svg>`;

  await sendMessage("Merge Conflict Detected", {
    container: { variant: "warning" },
    blocks: [
      {
        type: "text",
        text: "## \u{1F500} Merge Conflict \u{2014} `feature/auth-refresh` \u{2192} `main`\n\n1 file with conflicts detected. Both branches modified the same file.",
      },
      {
        type: "svg",
        content: svg,
        alt: "Git branch topology showing main and feature branch diverging with a conflict marker on auth/middleware.ts",
        maxHeight: "260px",
      },
      {
        type: "code",
        language: "diff",
        code: "<<<<<<< main (g7h8i9)\n+ import { rateLimit } from './rate-limiter';\n+ \n+ export const authMiddleware = async (req, res, next) => {\n+   await rateLimit(req.ip, 100, '15m');\n=======\n+ import { refreshJWT } from './jwt-refresh';\n+ \n+ export const authMiddleware = async (req, res, next) => {\n+   if (isTokenExpiring(req.token)) {\n+     req.token = await refreshJWT(req.token);\n+   }\n>>>>>>> feature/auth-refresh (p7q8r9)",
      },
      {
        type: "alert",
        severity: "info",
        title: "AI Analysis",
        text: "Both branches modified `auth/middleware.ts` \u{2014} main added rate limiting, feature added JWT refresh. **These are compatible changes** and can be auto-merged by combining both import statements and middleware logic.",
      },
      { type: "separator" },
      {
        type: "actions",
        elements: [
          {
            type: "button",
            label: "Accept Both (auto-merge)",
            action: "merge-both",
            style: "success",
          },
          {
            type: "button",
            label: "Accept Main",
            action: "merge-main",
            style: "secondary",
          },
          {
            type: "button",
            label: "Accept Feature",
            action: "merge-feature",
            style: "secondary",
          },
          {
            type: "button",
            label: "Open Editor",
            action: "open-editor",
            style: "secondary",
          },
        ],
      },
    ],
  });
}

// ═══════════════════════════════════════════════════════════════════════
// DEMO 7: Database Migration Planner
// ═══════════════════════════════════════════════════════════════════════

async function demo7_dbmigration() {
  console.log("7. Database Migration Planner...");

  const svg = `<svg viewBox="0 0 700 280" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <style>
        @keyframes fadeInCol { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: translateY(0); } }
        @keyframes strikeOut { from { width: 0; } to { width: 80; } }
        @keyframes glowGreen { 0%,100% { opacity: 0.5; } 50% { opacity: 1; } }
        .table-bg { fill: #1e293b; stroke: #334155; stroke-width: 1.5; }
        .table-header { fill: #0f172a; }
        .col-name { font-family: monospace; font-size: 9px; fill: #e2e8f0; }
        .col-type { font-family: monospace; font-size: 8px; fill: #64748b; }
        .table-title { font-family: system-ui; font-size: 11px; font-weight: 700; fill: #e2e8f0; }
        .arrow-label { font-family: system-ui; font-size: 8px; fill: #94a3b8; }
      </style>
      <marker id="arrowMigrate" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="6" markerHeight="6" orient="auto">
        <path d="M 0 0 L 10 5 L 0 10 z" fill="#06b6d4"/>
      </marker>
    </defs>
    <rect width="700" height="280" rx="12" fill="#0f172a"/>

    <text x="350" y="25" text-anchor="middle" fill="#94a3b8" font-family="system-ui" font-size="10" font-weight="600" letter-spacing="1">SCHEMA MIGRATION: users \u{2192} actors + user_credentials</text>

    <!-- BEFORE: users table -->
    <g transform="translate(40,45)">
      <text class="table-title" x="95" y="0" text-anchor="middle">BEFORE</text>
      <rect class="table-bg" x="0" y="8" width="190" height="220" rx="6"/>
      <rect class="table-header" x="1" y="9" width="188" height="24" rx="6"/>
      <text x="95" y="26" text-anchor="middle" fill="#f59e0b" font-family="monospace" font-size="10" font-weight="700">users</text>

      <text class="col-name" x="12" y="52">id</text><text class="col-type" x="150" y="52">uuid PK</text>
      <text class="col-name" x="12" y="70">username</text><text class="col-type" x="150" y="70">varchar</text>
      <text class="col-name" x="12" y="88">email</text><text class="col-type" x="150" y="88">varchar</text>
      <text class="col-name" x="12" y="106">password_hash</text><text class="col-type" x="150" y="106">varchar</text>
      <text class="col-name" x="12" y="124">display_name</text><text class="col-type" x="150" y="124">varchar</text>
      <text class="col-name" x="12" y="142">avatar_url</text><text class="col-type" x="150" y="142">text</text>
      <text class="col-name" x="12" y="160">email_verified</text><text class="col-type" x="150" y="160">boolean</text>
      <text class="col-name" x="12" y="178">created_at</text><text class="col-type" x="150" y="178">timestamp</text>
      <text class="col-name" x="12" y="196">suspended_at</text><text class="col-type" x="150" y="196">timestamp</text>

      <!-- Strikethrough on fields being moved -->
      <line x1="10" y1="86" x2="170" y2="86" stroke="#ef4444" stroke-width="1.5" opacity="0.7" style="animation: strikeOut 0.5s ease-out 1s both"/>
      <line x1="10" y1="104" x2="170" y2="104" stroke="#ef4444" stroke-width="1.5" opacity="0.7" style="animation: strikeOut 0.5s ease-out 1.2s both"/>
      <line x1="10" y1="158" x2="170" y2="158" stroke="#ef4444" stroke-width="1.5" opacity="0.7" style="animation: strikeOut 0.5s ease-out 1.4s both"/>
      <line x1="10" y1="194" x2="170" y2="194" stroke="#ef4444" stroke-width="1.5" opacity="0.7" style="animation: strikeOut 0.5s ease-out 1.6s both"/>
    </g>

    <!-- Migration arrows -->
    <path d="M 240 120 L 320 80" stroke="#06b6d4" stroke-width="1.5" stroke-dasharray="4 3" marker-end="url(#arrowMigrate)" fill="none"/>
    <path d="M 240 160 L 320 200" stroke="#06b6d4" stroke-width="1.5" stroke-dasharray="4 3" marker-end="url(#arrowMigrate)" fill="none"/>
    <text class="arrow-label" x="265" y="75">identity</text>
    <text class="arrow-label" x="260" y="190">credentials</text>

    <!-- AFTER: actors table -->
    <g transform="translate(330,45)" style="animation: fadeInCol 0.5s ease-out 0.5s both">
      <text class="table-title" x="85" y="0" text-anchor="middle">AFTER</text>
      <rect class="table-bg" x="0" y="8" width="170" height="130" rx="6"/>
      <rect class="table-header" x="1" y="9" width="168" height="24" rx="6"/>
      <text x="85" y="26" text-anchor="middle" fill="#10b981" font-family="monospace" font-size="10" font-weight="700">actors</text>

      <text class="col-name" x="12" y="52">id</text><text class="col-type" x="130" y="52">uuid PK</text>
      <text class="col-name" x="12" y="70">username</text><text class="col-type" x="130" y="70">varchar</text>
      <text class="col-name" x="12" y="88">display_name</text><text class="col-type" x="130" y="88">varchar</text>
      <text class="col-name" x="12" y="106">avatar_url</text><text class="col-type" x="130" y="106">text</text>
      <text class="col-name" x="12" y="124">created_at</text><text class="col-type" x="130" y="124">timestamp</text>
    </g>

    <!-- AFTER: user_credentials table -->
    <g transform="translate(330,185)" style="animation: fadeInCol 0.5s ease-out 0.8s both">
      <rect class="table-bg" x="0" y="8" width="170" height="85" rx="6"/>
      <rect class="table-header" x="1" y="9" width="168" height="24" rx="6"/>
      <text x="85" y="26" text-anchor="middle" fill="#10b981" font-family="monospace" font-size="10" font-weight="700">user_credentials</text>

      <text class="col-name" x="12" y="52">actor_id</text><text class="col-type" x="130" y="52">uuid FK</text>
      <text class="col-name" x="12" y="70">email</text><text class="col-type" x="130" y="70">varchar</text>
      <text class="col-name" x="12" y="88">password_hash</text>
    </g>

    <!-- NEW column indicator -->
    <g transform="translate(520,55)" style="animation: fadeInCol 0.5s ease-out 1.2s both">
      <rect width="150" height="60" rx="6" fill="#022c22" stroke="#10b981" stroke-width="1" stroke-dasharray="4 2"/>
      <text x="75" y="18" text-anchor="middle" fill="#6ee7b7" font-family="system-ui" font-size="9" font-weight="600">+ NEW COLUMNS</text>
      <text x="75" y="36" text-anchor="middle" fill="#6ee7b7" font-family="monospace" font-size="8">status: varchar</text>
      <text x="75" y="50" text-anchor="middle" fill="#6ee7b7" font-family="monospace" font-size="8">custom_status: text</text>
    </g>

    <!-- Backward compat view -->
    <g transform="translate(520,135)" style="animation: fadeInCol 0.5s ease-out 1.5s both">
      <rect width="150" height="40" rx="6" fill="#1e293b" stroke="#f59e0b" stroke-width="1" stroke-dasharray="4 2"/>
      <text x="75" y="18" text-anchor="middle" fill="#fcd34d" font-family="system-ui" font-size="9" font-weight="600">COMPAT VIEW</text>
      <text x="75" y="34" text-anchor="middle" fill="#fcd34d" font-family="monospace" font-size="8">CREATE VIEW users AS...</text>
    </g>
  </svg>`;

  await sendMessage("Schema Migration Plan", {
    blocks: [
      {
        type: "text",
        text: "## \u{1F5C4}\u{FE0F} Migration: Split `users` into `actors` + `user_credentials`\n\nSeparates identity from auth credentials for cleaner agent/bot support.",
      },
      {
        type: "svg",
        content: svg,
        alt: "ERD showing users table splitting into actors and user_credentials tables with migration arrows",
        maxHeight: "320px",
      },
      {
        type: "list",
        style: "ordered",
        items: [
          {
            text: "Create `actors` table with identity columns",
            icon: "1\u{FE0F}\u{20E3}",
          },
          {
            text: "Create `user_credentials` table with auth columns",
            icon: "2\u{FE0F}\u{20E3}",
          },
          {
            text: "Migrate data: `INSERT INTO actors SELECT ... FROM users`",
            icon: "3\u{FE0F}\u{20E3}",
          },
          {
            text: "Create backward-compat `users` VIEW",
            icon: "4\u{FE0F}\u{20E3}",
          },
          {
            text: "Update foreign keys on dependent tables",
            icon: "5\u{FE0F}\u{20E3}",
          },
        ],
      },
      {
        type: "code",
        language: "sql",
        code: "-- Step 1: Create new tables\nCREATE TABLE actors (\n  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),\n  username VARCHAR(32) UNIQUE NOT NULL,\n  display_name VARCHAR(64),\n  avatar_url TEXT,\n  created_at TIMESTAMPTZ DEFAULT NOW()\n);\n\n-- Step 4: Backward-compat view\nCREATE VIEW users AS\n  SELECT a.*, uc.email, uc.email_verified\n  FROM actors a\n  LEFT JOIN user_credentials uc ON uc.actor_id = a.id;",
      },
      {
        type: "progress",
        label: "Estimated Migration Time",
        value: 35,
        status: "~30s lock on users table (12,847 rows)",
        variant: "warning",
      },
      {
        type: "alert",
        severity: "warning",
        title: "Potential Data Risk",
        text: "The `users` table will be renamed. All raw SQL queries using `FROM users` must be updated to `FROM actors`. A backward-compat VIEW is created but has read-only limitations.",
      },
      { type: "separator" },
      {
        type: "actions",
        elements: [
          {
            type: "button",
            label: "Execute Migration",
            action: "exec-migration",
            style: "success",
            trustCue: "This will lock the users table for ~30s",
          },
          {
            type: "button",
            label: "Dry Run",
            action: "dry-run",
            style: "primary",
          },
          {
            type: "button",
            label: "Export SQL",
            action: "export-sql",
            style: "secondary",
          },
        ],
      },
    ],
  });
}

// ═══════════════════════════════════════════════════════════════════════
// DEMO 8: Sprint Retrospective Radar Chart
// ═══════════════════════════════════════════════════════════════════════

async function demo8_retro() {
  console.log("8. Sprint Retrospective Radar...");

  // Radar chart with 5 axes: Velocity, Quality, Morale, Collaboration, Tech Debt
  // Previous sprint (dashed) vs current sprint (solid)
  const svg = `<svg viewBox="0 0 500 420" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <style>
        @keyframes drawPrev { from { stroke-dashoffset: 1000; } to { stroke-dashoffset: 0; } }
        @keyframes morphToCurrent {
          from { opacity: 0; }
          to { opacity: 0.25; }
        }
        @keyframes drawCurrent { from { stroke-dashoffset: 1000; opacity: 0; } to { stroke-dashoffset: 0; opacity: 1; } }
        @keyframes labelFade { from { opacity: 0; } to { opacity: 1; } }
      </style>
    </defs>
    <rect width="500" height="420" rx="12" fill="#0f172a"/>
    <text x="250" y="28" text-anchor="middle" fill="#e2e8f0" font-family="system-ui" font-size="12" font-weight="600">Sprint 42 Team Health</text>

    <g transform="translate(250,220)">
      <!-- Grid rings -->
      <circle r="160" fill="none" stroke="#1e293b" stroke-width="0.5"/>
      <circle r="120" fill="none" stroke="#1e293b" stroke-width="0.5"/>
      <circle r="80" fill="none" stroke="#1e293b" stroke-width="0.5"/>
      <circle r="40" fill="none" stroke="#1e293b" stroke-width="0.5"/>

      <!-- Axis lines (5 axes at 72deg intervals) -->
      <!-- Velocity: top (270deg) -->
      <line x1="0" y1="0" x2="0" y2="-165" stroke="#334155" stroke-width="0.5"/>
      <!-- Quality: top-right (342deg) -->
      <line x1="0" y1="0" x2="157" y2="-51" stroke="#334155" stroke-width="0.5"/>
      <!-- Collaboration: bottom-right (54deg) -->
      <line x1="0" y1="0" x2="97" y2="133" stroke="#334155" stroke-width="0.5"/>
      <!-- Tech Debt: bottom-left (126deg) -->
      <line x1="0" y1="0" x2="-97" y2="133" stroke="#334155" stroke-width="0.5"/>
      <!-- Morale: top-left (198deg) -->
      <line x1="0" y1="0" x2="-157" y2="-51" stroke="#334155" stroke-width="0.5"/>

      <!-- Axis labels -->
      <text x="0" y="-175" text-anchor="middle" fill="#e2e8f0" font-family="system-ui" font-size="11" font-weight="600" style="animation: labelFade 0.5s ease-out 0.5s both">Velocity</text>
      <text x="172" y="-46" text-anchor="start" fill="#e2e8f0" font-family="system-ui" font-size="11" font-weight="600" style="animation: labelFade 0.5s ease-out 0.7s both">Quality</text>
      <text x="105" y="150" text-anchor="start" fill="#e2e8f0" font-family="system-ui" font-size="11" font-weight="600" style="animation: labelFade 0.5s ease-out 0.9s both">Collaboration</text>
      <text x="-105" y="150" text-anchor="end" fill="#e2e8f0" font-family="system-ui" font-size="11" font-weight="600" style="animation: labelFade 0.5s ease-out 1.1s both">Tech Debt</text>
      <text x="-172" y="-46" text-anchor="end" fill="#e2e8f0" font-family="system-ui" font-size="11" font-weight="600" style="animation: labelFade 0.5s ease-out 1.3s both">Morale</text>

      <!-- Previous sprint polygon (dashed, dimmer) -->
      <!-- Values: Velocity=65%, Quality=70%, Collab=55%, TechDebt=40%, Morale=50% -->
      <polygon points="0,-104 110,-22 59,72 -38,72 -110,-22"
        fill="#3b82f6" fill-opacity="0.08"
        stroke="#3b82f6" stroke-width="1.5" stroke-dasharray="5 3"
        opacity="0.5"
        style="animation: drawPrev 1s ease-out 0.5s both"/>

      <!-- Current sprint polygon (solid) -->
      <!-- Values: Velocity=80%, Quality=85%, Collab=75%, TechDebt=50%, Morale=70% -->
      <polygon points="0,-128 133,-27 73,100 -48,100 -133,-27"
        fill="#10b981" fill-opacity="0" stroke="none"
        style="animation: morphToCurrent 1s ease-out 1.5s both"/>
      <polygon points="0,-128 133,-27 73,100 -48,100 -133,-27"
        fill="none"
        stroke="#10b981" stroke-width="2.5"
        stroke-dasharray="1000"
        style="animation: drawCurrent 1.5s ease-out 1s both"/>

      <!-- Data point dots (current) -->
      <circle cx="0" cy="-128" r="4" fill="#10b981" style="animation: labelFade 0.3s ease-out 1.8s both"/>
      <circle cx="133" cy="-27" r="4" fill="#10b981" style="animation: labelFade 0.3s ease-out 2s both"/>
      <circle cx="73" cy="100" r="4" fill="#10b981" style="animation: labelFade 0.3s ease-out 2.2s both"/>
      <circle cx="-48" cy="100" r="4" fill="#10b981" style="animation: labelFade 0.3s ease-out 2.4s both"/>
      <circle cx="-133" cy="-27" r="4" fill="#10b981" style="animation: labelFade 0.3s ease-out 2.6s both"/>

      <!-- Score labels -->
      <text x="10" y="-132" fill="#6ee7b7" font-family="monospace" font-size="9" style="animation: labelFade 0.3s ease-out 1.9s both">80</text>
      <text x="138" y="-22" fill="#6ee7b7" font-family="monospace" font-size="9" style="animation: labelFade 0.3s ease-out 2.1s both">85</text>
      <text x="78" y="97" fill="#6ee7b7" font-family="monospace" font-size="9" style="animation: labelFade 0.3s ease-out 2.3s both">75</text>
      <text x="-68" y="97" fill="#fcd34d" font-family="monospace" font-size="9" style="animation: labelFade 0.3s ease-out 2.5s both">50</text>
      <text x="-148" y="-22" fill="#6ee7b7" font-family="monospace" font-size="9" style="animation: labelFade 0.3s ease-out 2.7s both">70</text>
    </g>

    <!-- Legend -->
    <g transform="translate(30,395)">
      <line x1="0" y1="0" x2="20" y2="0" stroke="#10b981" stroke-width="2.5"/>
      <text x="25" y="4" fill="#94a3b8" font-family="system-ui" font-size="9">Sprint 42 (current)</text>
      <line x1="140" y1="0" x2="160" y2="0" stroke="#3b82f6" stroke-width="1.5" stroke-dasharray="5 3" opacity="0.5"/>
      <text x="165" y="4" fill="#64748b" font-family="system-ui" font-size="9">Sprint 41 (previous)</text>
    </g>
  </svg>`;

  await sendMessage("Sprint Retrospective", {
    blocks: [
      {
        type: "text",
        text: "## \u{1F4C8} Sprint 42 \u{2014} Team Health Report\n\nOverall improvement across all dimensions. Tech debt remains the weakest area.",
      },
      {
        type: "svg",
        content: svg,
        alt: "Radar chart showing Sprint 42 team health across 5 dimensions with comparison to Sprint 41",
        maxHeight: "460px",
      },
      {
        type: "card",
        title: "\u{2B06}\u{FE0F} Top Improvement: Quality (+15pts)",
        body: "Test coverage jumped from 78% to 93% after adopting the new integration test framework. Zero P1 bugs this sprint.",
      },
      {
        type: "card",
        title: "\u{26A0}\u{FE0F} Top Concern: Tech Debt (50/100)",
        subtitle: "Unchanged from last sprint",
        body: "Legacy payment module still blocks the billing refactor. Team estimates 2 sprints of dedicated work to clear the backlog.",
      },
      {
        type: "accordion",
        sections: [
          {
            title: "Velocity: 80/100 (+15)",
            content:
              "**Story points completed:** 34/38 planned\n**Cycle time:** 2.1 days avg (down from 3.4)\n**Blockers:** 1 external dependency (resolved day 3)",
          },
          {
            title: "Quality: 85/100 (+15)",
            content:
              "**Bugs shipped:** 0 P1, 2 P3\n**Test coverage:** 93% (+15%)\n**Code review turnaround:** 4hrs avg",
          },
          {
            title: "Collaboration: 75/100 (+20)",
            content:
              "**Pair programming sessions:** 8 (up from 2)\n**Cross-team PRs:** 5\n**Knowledge sharing:** 2 tech talks",
          },
          {
            title: "Tech Debt: 50/100 (+10)",
            content:
              "**Debt items resolved:** 3/12\n**New debt introduced:** 1\n**Critical debt:** Payment module legacy code",
          },
          {
            title: "Morale: 70/100 (+20)",
            content:
              "**Team satisfaction:** 4.2/5\n**Overtime hours:** 3hrs total (down from 18)\n**Celebration:** Shipped customer-facing feature ahead of schedule",
          },
        ],
      },
      { type: "separator" },
      { type: "text", text: "**Vote on next sprint focus:**" },
      {
        type: "actions",
        elements: [
          {
            type: "button-group",
            action: "retro-vote",
            options: [
              { label: "Reduce Tech Debt", value: "tech-debt" },
              { label: "Improve Test Coverage", value: "test-coverage" },
              { label: "Address Capacity", value: "capacity" },
              { label: "Knowledge Sharing", value: "knowledge" },
            ],
          },
        ],
      },
    ],
  });
}

// ═══════════════════════════════════════════════════════════════════════
// DEMO 9: Interactive Onboarding Tutorial
// ═══════════════════════════════════════════════════════════════════════

async function demo9_onboarding() {
  console.log("9. Onboarding Tutorial...");

  const svg = `<svg viewBox="0 0 600 300" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <style>
        @keyframes msgSlideIn { from { opacity: 0; transform: translateX(-20px); } to { opacity: 1; transform: translateX(0); } }
        @keyframes channelPulse { 0%,100% { stroke-opacity: 0.3; } 50% { stroke-opacity: 1; } }
        @keyframes flowDot { 0% { cy: 40; opacity: 0; } 50% { opacity: 1; } 100% { cy: 200; opacity: 0; } }
        @keyframes typingDots { 0%,100% { opacity: 0.3; } 50% { opacity: 1; } }
        .panel-bg { fill: #1e293b; stroke: #334155; stroke-width: 1; }
        .channel-name { font-family: system-ui; font-size: 10px; fill: #94a3b8; }
        .msg-bg { fill: #0f172a; }
        .msg-text { font-family: system-ui; font-size: 9px; fill: #e2e8f0; }
        .msg-user { font-family: system-ui; font-size: 9px; font-weight: 600; fill: #10b981; }
      </style>
    </defs>
    <rect width="600" height="300" rx="12" fill="#020617"/>

    <!-- Server sidebar -->
    <rect x="10" y="10" width="50" height="280" rx="8" fill="#0f172a" stroke="#1e293b" stroke-width="1"/>
    <circle cx="35" cy="40" r="16" fill="#065f46" stroke="#10b981" stroke-width="1.5" style="animation: channelPulse 2s ease-in-out infinite"/>
    <text x="35" y="44" text-anchor="middle" fill="#6ee7b7" font-family="system-ui" font-size="10" font-weight="700">C</text>
    <circle cx="35" cy="80" r="12" fill="#1e293b" stroke="#334155" stroke-width="1"/>
    <text x="35" y="84" text-anchor="middle" fill="#64748b" font-family="system-ui" font-size="9">+</text>

    <!-- Channel list -->
    <rect x="65" y="10" width="130" height="280" rx="0" fill="#0f172a" stroke="#1e293b" stroke-width="1"/>
    <text x="80" y="35" fill="#64748b" font-family="system-ui" font-size="8" font-weight="600" letter-spacing="1">CHANNELS</text>
    <rect x="72" y="42" width="116" height="24" rx="4" fill="#1e293b"/>
    <text x="80" y="58" fill="#e2e8f0" font-family="system-ui" font-size="10"># general</text>
    <text x="80" y="80" class="channel-name"># announcements</text>
    <text x="80" y="100" class="channel-name"># random</text>
    <text x="80" y="120" class="channel-name"># dev-ops</text>

    <!-- Animated flow dots showing messages flowing into channel -->
    <circle cx="130" cy="40" r="3" fill="#10b981">
      <animate attributeName="cy" values="40;200" dur="2s" repeatCount="indefinite"/>
      <animate attributeName="opacity" values="0;1;0" dur="2s" repeatCount="indefinite"/>
    </circle>
    <circle cx="145" cy="60" r="2" fill="#06b6d4">
      <animate attributeName="cy" values="60;220" dur="2.5s" repeatCount="indefinite" begin="0.5s"/>
      <animate attributeName="opacity" values="0;1;0" dur="2.5s" repeatCount="indefinite" begin="0.5s"/>
    </circle>

    <!-- Chat area -->
    <rect x="200" y="10" width="390" height="280" rx="0" fill="#0f172a"/>
    <rect x="200" y="10" width="390" height="35" fill="#0f172a" stroke="#1e293b" stroke-width="0 0 1 0"/>
    <text x="215" y="33" fill="#e2e8f0" font-family="system-ui" font-size="12" font-weight="600"># general</text>

    <!-- Messages -->
    <g transform="translate(215, 60)" style="animation: msgSlideIn 0.5s ease-out 0.3s both">
      <circle cx="0" cy="8" r="12" fill="#1e3a5f"/>
      <text x="0" y="12" text-anchor="middle" fill="#60a5fa" font-family="system-ui" font-size="9" font-weight="700">A</text>
      <text class="msg-user" x="20" y="5" fill="#60a5fa">Alice</text>
      <text class="msg-text" x="20" y="18">Hey team! Sprint review at 3pm today</text>
    </g>

    <g transform="translate(215, 100)" style="animation: msgSlideIn 0.5s ease-out 0.6s both">
      <circle cx="0" cy="8" r="12" fill="#065f46"/>
      <text x="0" y="12" text-anchor="middle" fill="#6ee7b7" font-family="system-ui" font-size="9" font-weight="700">B</text>
      <text class="msg-user" x="20" y="5">Bot</text>
      <rect x="20" y="10" width="340" height="55" rx="6" fill="#1e293b" stroke="#334155" stroke-width="1"/>
      <text x="30" y="26" fill="#e2e8f0" font-family="system-ui" font-size="9" font-weight="600">\u{1F4CA} Sprint 42 Summary</text>
      <rect x="30" y="33" width="200" height="6" rx="3" fill="#065f46"/>
      <rect x="30" y="33" width="170" height="6" rx="3" fill="#10b981"/>
      <text x="30" y="55" fill="#94a3b8" font-family="system-ui" font-size="8">34/38 story points \u{2022} 89% complete</text>
    </g>

    <g transform="translate(215, 180)" style="animation: msgSlideIn 0.5s ease-out 0.9s both">
      <circle cx="0" cy="8" r="12" fill="#3b1764"/>
      <text x="0" y="12" text-anchor="middle" fill="#c4b5fd" font-family="system-ui" font-size="9" font-weight="700">C</text>
      <text class="msg-user" x="20" y="5" fill="#c4b5fd">Carlos</text>
      <text class="msg-text" x="20" y="18">Looks great! I'll present the auth refactor</text>
    </g>

    <!-- Typing indicator -->
    <g transform="translate(215, 225)" style="animation: msgSlideIn 0.5s ease-out 1.2s both">
      <circle cx="225" cy="10" r="3" fill="#64748b" style="animation: typingDots 1s infinite"/>
      <circle cx="235" cy="10" r="3" fill="#64748b" style="animation: typingDots 1s infinite 0.2s"/>
      <circle cx="245" cy="10" r="3" fill="#64748b" style="animation: typingDots 1s infinite 0.4s"/>
    </g>

    <!-- Message input -->
    <rect x="205" y="252" width="380" height="32" rx="6" fill="#1e293b" stroke="#334155" stroke-width="1"/>
    <text x="220" y="272" fill="#475569" font-family="system-ui" font-size="10">Message #general</text>
  </svg>`;

  await sendMessage("Welcome to Commune!", {
    blocks: [
      {
        type: "text",
        text: "## \u{1F44B} Welcome! Here's how Commune works\n\n**Channels** are where conversations happen. Messages flow in real-time, and bots can send rich interactive content.",
      },
      {
        type: "svg",
        content: svg,
        alt: "Animated illustration of the Commune interface showing servers, channels, messages, and a bot sending a GenUI progress block",
        maxHeight: "340px",
      },
      {
        type: "text",
        text: "**What makes Commune different:**\n- \u{1F3A8} **GenUI blocks** \u{2014} Bots send structured, interactive UI (not just text)\n- \u{1F4CA} **Live SVG graphics** \u{2014} Animated diagrams and dashboards right in chat\n- \u{1F3AD} **Visual effects** \u{2014} Fireworks, confetti, and more for celebrations\n- \u{1F399}\u{FE0F} **Voice channels** \u{2014} Built-in voice and screen sharing\n- \u{1F4E6} **Artifacts** \u{2014} Rich HTML/Markdown documents with a dedicated viewer",
      },
      { type: "separator" },
      {
        type: "actions",
        elements: [
          {
            type: "checkbox",
            action: "onboard-understand",
            label: "I understand how channels work",
          },
          {
            type: "button",
            label: "Next: Agents & Bots \u{2192}",
            action: "onboard-next",
            style: "primary",
          },
          {
            type: "button",
            label: "Skip Tutorial",
            action: "onboard-skip",
            style: "secondary",
          },
        ],
      },
    ],
  });
}

// ═══════════════════════════════════════════════════════════════════════
// Main
// ═══════════════════════════════════════════════════════════════════════

const demoNum = parseInt(process.argv[2] ?? "0");
const demos = [
  demo1_cicd,
  demo2_incident,
  demo3_art,
  demo4_network,
  demo5_abtest,
  demo6_gitmerge,
  demo7_dbmigration,
  demo8_retro,
  demo9_onboarding,
];

if (demoNum > 0 && demoNum <= demos.length) {
  await demos[demoNum - 1]!();
} else {
  for (const demo of demos) {
    await demo();
    await new Promise((r) => setTimeout(r, 500));
  }
}

console.log("Done!");
process.exit(0);
