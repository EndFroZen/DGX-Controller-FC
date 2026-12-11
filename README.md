# DGX-Controller-FC

หน้าเว็บ monitor เครื่อง DGX (Next.js 16) — เก็บค่า GPU / CPU / RAM / ดิสก์ / เครือข่าย ลง SQLite ทุก 5 วินาที ดูได้หลายเครื่อง: เครื่องที่รันเว็บเก็บค่าของตัวเอง ส่วนเครื่องอื่นรัน agent ส่งข้อมูลเข้ามา

## รัน

```bash
npm install
npm run build
npm start            # http://<host>:3000
# หรือระหว่างพัฒนา: npm run dev
```

รันถาวรด้วย pm2 (ตั้งค่าไว้ใน `ecosystem.config.cjs`)

```bash
npm run build
pm2 start ecosystem.config.cjs   # หรือ pm2 restart dgx-monitor หลัง build ใหม่
pm2 save                         # ครั้งแรกให้รัน pm2 startup เพื่อให้เริ่มเองตอนบูต
pm2 logs dgx-monitor
```

ตัวเก็บข้อมูลเริ่มทำงานเองตอนเซิร์ฟเวอร์เปิด (`src/instrumentation.ts`) ไม่ต้องรันแยก

## ตั้งค่า (environment variables)

| ตัวแปร | ค่าเริ่มต้น | ความหมาย |
|---|---|---|
| `DGX_DB_PATH` | `./data/dgx-monitor.db` | ไฟล์ SQLite |
| `DGX_SAMPLE_INTERVAL_MS` | `5000` | เก็บข้อมูลทุกกี่ ms |
| `DGX_RETENTION_DAYS` | `30` | ลบข้อมูลที่เก่ากว่านี้ |
| `DGX_AGENT_TOKEN` | (ว่าง) | token ที่ agent ต้องส่งมา ถ้าว่างจะไม่รับข้อมูลจากเครื่องอื่น |
| `DGX_HOST_NAME` | hostname | ชื่อที่ใช้แสดงเครื่องที่รันเว็บ |
| `DGX_LOCAL_COLLECTOR` | `1` | ตั้งเป็น `0` ถ้าไม่ต้องการเก็บค่าของเครื่องที่รันเว็บ |

## เพิ่มเครื่องอื่น (agent)

1. ที่เครื่องที่รันเว็บ ใส่ `DGX_AGENT_TOKEN=<ค่าจาก openssl rand -hex 24>` ลงใน `.env` แล้วรีสตาร์ทเว็บ
2. ที่เครื่องอื่น (ต้องมี Node 18.15 ขึ้นไป และ `nvidia-smi`) ให้ copy โฟลเดอร์ `agent/` ไปไว้ เช่นที่ `/opt/dgx-agent` ไม่ต้องรัน `npm install`
3. สร้างไฟล์ `/opt/dgx-agent/.env` ตามตัวอย่างใน `agent/.env.example` (`DGX_SERVER`, `DGX_AGENT_TOKEN`, และ `DGX_AGENT_NAME` ถ้าต้องการ)
4. ลองรันด้วย `node /opt/dgx-agent/dgx-agent.mjs` ก่อน ถ้าส่งได้ ให้ตั้งเป็น service ตามที่เขียนไว้ใน `agent/dgx-agent.service`

เครื่องจะขึ้นในแถบข้างของหน้าเว็บเองหลังส่งข้อมูลครั้งแรก ถ้าไม่ได้รับข้อมูลเกิน 15 วินาที จะแสดงเป็นออฟไลน์

## โครงสร้าง

- `agent/metrics.mjs` — อ่าน `nvidia-smi`, `/proc/stat`, `/proc/meminfo`, `/proc/net/dev`, thermal zones (ทั้งเว็บและ agent ใช้ไฟล์นี้)
- `agent/dgx-agent.mjs` — agent ที่ส่งข้อมูลมาที่ `POST /api/ingest`
- `src/lib/collector.ts` — ตรวจและบันทึกข้อมูลที่ได้รับ และเก็บค่าของเครื่องที่รันเว็บ
- `src/lib/db.ts` — schema SQLite (`hosts`, `system_metrics`, `gpu_metrics`, `gpu_processes` ทุกตารางมีคอลัมน์ `host`) ใช้ `node:sqlite` ที่มากับ Node 22.5+ ไม่ต้องลง native module ถ้าเปิดฐานข้อมูลจากเวอร์ชันที่ดูได้เครื่องเดียว ข้อมูลเก่าจะถูกย้ายมาเป็นของเครื่องที่รันเว็บให้เอง
- `GET /api/hosts` — รายชื่อเครื่องและเวลาที่ส่งข้อมูลล่าสุด
- `GET /api/metrics/latest?host=` — ค่าล่าสุด
- `GET /api/metrics/history?host=&range=15m|1h|6h|24h|7d|30d` — ข้อมูลย้อนหลัง เฉลี่ยเป็นช่วงให้ได้ไม่เกิน 300 จุด (ถ้าไม่ใส่ `host` จะใช้เครื่องที่รันเว็บ)

หมายเหตุ: บน DGX Spark (GB10) GPU ใช้หน่วยความจำร่วมกับระบบ `nvidia-smi` จึงไม่รายงาน memory ของ GPU — ดูที่การ์ด "หน่วยความจำ (unified)" แทน
