# 🍎 نشر YOU'RE DEAD 3D على Apple App Store

## الطريق (٣ خيارات — من الأسهل للأقوى)

### الخيار 1: خدمة تغليف سحابية بدون Mac (الأسهل — يوم واحد)
خدمات مثل **Median.co** أو **WebViewGold** أو **Appilix**:
1. سجّل في Median.co وحسّن خطة النشر
2. أدخل رابط موقعك: https://github.esamsaif397-6f8.workers.dev/
3. ارفع الأيقونة: `apple-touch-icon.png` (في جذر الموقع)
4. ستولّد لك التطبيق، ثم ارفعه عبر **App Store Connect** من متصفحك
   (أو تطبيق Transporter من أي Mac، أو يقدمون خدمة الرفع)

### الخيار 2: بناء سحابي بـ Capacitor + Codemagic (بدون Mac)
1. أنشئ مشروع Capacitor يغلّف الرابط (دليل موجز بالأسفل)
2. اربط المستودع بـ Codemagic.io (يعطي Mac سحابي مجاني 500 دقيقة/شهر)
3. Codemagic يبني ويرفع لـ App Store Connect بعد تسجيل دخول Apple من خطواتهم الآمنة

### الخيار 3: Xcode يدويًا (إن وُجد Mac — الأكثر تحكمًا)
1. افتح Xcode → Create New Project → iOS App (SwiftUI) باسم `YD3D`
2. استبدل محتوى `ContentView.swift` بالكود في `YD3DApp.swift` هنا
3. عدّل `Info.plist` حسب `Info.plist-keys.md` هنا
4. غيّر Bundle Identifier إلى معرّف حسابك (مثل com.yourname.yd3d)
5.Signing & Capabilities → Team = حسابك
6. Product → Archive → Distribute App → App Store Connect
7. من appstoreconnect.apple.com أنشئ التطبيق واملأ البيانات من `AppStore-metadata.md`

## ⚠️ تحذير مهم من الرفض
Apple برفضت سابقًا تطبيقات "مجرد موقع داخل إطار" (دليل 4.2 Minimum Functionality).
احتمالات النجاح تزيد لو: أضفت ميزات أصلية (إشعارات، Game Center، حفظ offline أصلي).
الخدمات المذكورة في الخيار 1 معتادة على تجاوز هذا.
