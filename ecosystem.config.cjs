module.exports = {
  apps: [{
    name: "upscale-harun-studio",
    cwd: "/opt/upscale-app",
    script: "node_modules/next/dist/bin/next",
    args: "start -H 127.0.0.1 -p 3003",
    instances: 1,
    exec_mode: "fork",
    max_memory_restart: "1G",
    time: true,
    env: { NODE_ENV: "production" },
  }],
};
