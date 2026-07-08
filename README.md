# HAT Judge Full Flow v7

این نسخه برای استفاده واقعی‌تر آماده شده و از حالت دمو خارج شده است. صفحه ورود کاملاً از داشبورد جداست؛ تا قبل از ورود هیچ روم، آمار یا اطلاعاتی نمایش داده نمی‌شود.

## قابلیت‌های اصلی

- ثبت‌نام کاربر عادی با نام نمایشی، ایمیل، نام کاربری و رمز عبور
- نقش قاضی قابل ثبت‌نام نیست
- فقط دو قاضی داخلی/پیش‌فرض روی سرور ساخته می‌شوند
- Session Cookie واقعی برای ورود و خروج
- دیتابیس فایل‌محور در `data/hat-judge-db.json`
- آپلود فایل‌ها و رسیدها در `uploads/`
- ساخت روم توسط خریدار یا فروشنده
- Join شدن طرف مقابل با ID روم
- داشبورد کاربر برای ساخت/جوین/مدیریت روم‌های خودش
- داشبورد اختصاصی بزرگ برای قاضی، خارج از فضای کوچک چت
- پنل داشبورد و پنل جزئیات قابل بستن و باز کردن
- چت real-time با Socket.IO
- پیام چندخطی: `Enter` ارسال، `Shift + Enter` خط جدید
- فرم فروشنده داخل چت
- حفظ اطلاعات قبلی فروشنده بعد از رد قاضی
- بررسی اطلاعات فروشنده توسط قاضی با دکمه رد/قبول
- ارسال کارت قاضی داخل چت
- ثبت رسید واریز توسط خریدار با عکس اجباری
- عکس رسید واریز فقط برای قاضی قابل مشاهده است
- تایید نهایی مبلغ توسط قاضی
- کمیسیون پایه 5/10/15 درصد
- شیرینی درصدی و نوتیفای برای قاضی
- صداهای نوتیفای برای روم جدید، تغییر مرحله و پیام جدید
- بهینه‌سازی موبایل: فرم ورود اسکرول می‌شود و پنل‌ها در موبایل روی صفحه باز/بسته می‌شوند

## اجرای توسعه روی ویندوز

```cmd
cd hat-judge-room-full-flow
npm install
npm run dev
```

بعد باز کن:

```text
http://localhost:5173
```

در حالت توسعه، درخواست‌های `/api` و `/socket.io` از طریق Vite Proxy به سرور `3001` وصل می‌شوند. بنابراین حتی اگر مرورگر را با IP شبکه مثل `172.x.x.x:5173` باز کنی، Session درست می‌ماند.

## اجرای Production

```cmd
npm install
npm run build
npm start
```

سپس سایت از خود سرور روی این آدرس بالا می‌آید:

```text
http://localhost:3001
```

## قاضی‌ها

ثبت‌نام قاضی از صفحه سایت وجود ندارد. فقط این دو حساب پیش‌فرض توسط سرور ساخته می‌شوند:

```text
judge1 / Judge@12345
judge2 / Judge@12345
```

روی سرور واقعی حتماً رمزها را در `.env` عوض کن:

```env
JUDGE_1_USERNAME=judge1
JUDGE_1_PASSWORD=your-strong-password-1
JUDGE_1_DISPLAY_NAME=قاضی اول
JUDGE_2_USERNAME=judge2
JUDGE_2_PASSWORD=your-strong-password-2
JUDGE_2_DISPLAY_NAME=قاضی دوم
```

اگر در دیتابیس کسی نقش قاضی داشته باشد ولی جزو همین دو username نباشد، سرور او را خودکار به کاربر عادی تبدیل می‌کند.

## صداهای نوتیفای

سه فایل صدای خودت را اینجا بگذار:

```text
client/public/sounds/1.mp3
client/public/sounds/2.mp3
client/public/sounds/3.mp3
```

معنی فایل‌ها:

```text
1.mp3 = صدای قاضی وقتی روم جدید ساخته می‌شود
2.mp3 = صدای تغییر مرحله معامله
3.mp3 = صدای پیام جدید در روم
```

بعد دوباره Build بگیر:

```cmd
npm run build
npm start
```

## محل دیتابیس و فایل‌ها

```text
data/hat-judge-db.json
uploads/
```

برای بکاپ گرفتن، همین دو مسیر را نگه دار.

## تنظیم کارت قاضی

در `.env` می‌توانی کارت پیش‌فرض قاضی را تنظیم کنی:

```env
JUDGE_CARD_HOLDER=نام صاحب کارت
JUDGE_CARD_NUMBER=شماره کارت
JUDGE_SHEBA=شماره شبا
PORT=3001
```

## Docker

Build and run:

```sh
docker compose up --build
```

Open:

```text
http://localhost:3001
```

Runtime data stays on the host through these mounts:

```text
data/hat-judge-db.json
uploads/
```

For deployment, set strong judge passwords and card settings through environment variables or a `.env` file before starting Compose.
