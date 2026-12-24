# مفاتيح Info.plist المطلوبة (Xcode → Info tab)

| المفتاح | القيمة | الغرض |
|---------|--------|-------|
| UILaunchScreen | Dictionary فارغ | شاشة إطلاق فارغة = ملء شاشة حقيقي |
| UIRequiresFullScreen | YES | لا يسمح بتقسيم الشاشة (لعبة) |
| UISupportedInterfaceOrientations | LandscapeLeft + LandscapeRight | اللعبة أفقية |
| UIStatusBarHidden | YES | بلا شريط حالة |
| ITSAppUsesNonExemptEncryption | NO | يسرّع مراجعة Apple (التشفير المدمج فقط) |
