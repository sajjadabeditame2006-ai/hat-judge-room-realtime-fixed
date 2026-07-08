# نصب سریع روی ویندوز

داخل CMD:

```cmd
cd C:\Users\Sajjad\Desktop\hat-judge-room-full-flow
npm install
npm run dev
```

اگر پورت 3001 اشغال بود:

```cmd
netstat -ano | findstr :3001
taskkill /PID شماره_آخر /F
npm run dev
```

یا با پورت دیگر اجرا کن:

```cmd
set PORT=3010
npm run dev:server
```

برای نسخه نهایی:

```cmd
npm run build
npm start
```

قاضی از ثبت‌نام ساخته نمی‌شود. دو حساب قاضی پیش‌فرض این‌ها هستند:

```text
judge1 / Judge@12345
judge2 / Judge@12345
```

برای سرور واقعی، رمزها را در `.env` یا متغیر محیطی عوض کن.
