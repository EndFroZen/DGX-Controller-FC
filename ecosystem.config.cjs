// pm2: `pm2 start ecosystem.config.cjs` (after `npm run build`).
// scripts/next.mjs loads .env (PORT, HOSTNAME, DGX_*) before starting Next.js.
module.exports = {
  apps: [
    {
      name: "dgx-monitor",
      script: "scripts/next.mjs",
      args: "start",
      cwd: __dirname,
      interpreter: process.execPath,
      autorestart: true,
      max_restarts: 20,
      restart_delay: 3000,
      kill_timeout: 5000,
      time: true,
    },
  ],
};
