# إعداد متجر Shopify لـ Melty Desserts (خطوة بخطوة)

المتجر اللي بيشوفه الزبون بقى على **Shopify**، ولوحة التحكم (الطلبات، المخزون، التقارير، الأرباح) فضلت زي ما هي على موقعنا
`https://melty-desserts.youssefmakboul53.workers.dev/ar/admin`. أي طلب يتعمل على Shopify بيظهر في لوحة التحكم فوراً، ومصدره مكتوب **Shopify**.

الملفات اللي هتحتاجها:
- `melty-shopify-theme.zip` — الثيم (شكل الموقع) جاهز للرفع.
- `shopify/products-import.csv` — كل المنتجات (46 منتج) بالصور والأسعار والمقاسات والأسماء العربية.

> **تكلفة:** Shopify نفسه اشتراك مدفوع بعد الفترة التجريبية (ده قرارك). الثيم والربط ده **مش محتاجين أي تطبيق مدفوع**.

---

## 1) إنشاء المتجر
1. افتح https://www.shopify.com واضغط **Start free trial**.
2. سجّل بإيميلك، واختار اسم المتجر **Melty Desserts**.
3. من لوحة Shopify: **Settings** (تحت على الشمال) ← **General** ← **Store currency** اختار **Egyptian Pound (EGP)**، و **Time zone** اختار **Cairo** ← **Save**.

## 2) اللغة العربية
1. **Settings** ← **Languages** ← **Add language** ← اختار **Arabic** ← **Add**.
2. جنب Arabic اضغط **Publish**.
   الثيم بيقلب الصفحة يمين-لشمال لوحده، وكل نصوص الموقع العربية موجودة جواه.

## 3) أماكن الأسماء العربية (مرة واحدة بس، قبل استيراد المنتجات)
1. **Settings** ← **Metafields and metaobjects** (أو **Custom data**) ← **Products** ← **Add definition**:
   - Name: `Arabic name` — Namespace and key: `custom.name_ar` — Type: **Single line text** ← **Save**.
2. تاني **Add definition** في Products:
   - Name: `Arabic description` — Namespace and key: `custom.description_ar` — Type: **Multi-line text** ← **Save**.
3. ارجع واختار **Collections** ← **Add definition**:
   - Name: `Arabic name` — Namespace and key: `custom.name_ar` — Type: **Single line text** ← **Save**.

## 4) استيراد المنتجات
1. **Products** ← **Import** (فوق على اليمين).
2. **Add file** ← اختار `products-import.csv` ← **Upload and preview** ← **Import products**.
3. استنى الإيميل اللي بيقول إن الاستيراد خلص (دقيقة أو اتنين). الصور بتتنقل لـ Shopify لوحدها.
4. هيتعمل 4 أقسام (Collections) لوحدهم: Chocolates و Candy و Cookie pops و Dried fruits.
   ادخل كل واحد من **Products ← Collections**، انزل لـ **Metafields** ← **Arabic name** واكتب:
   الشوكولاتة · كاندي · كوكي بوبس · فواكه مجففة ← **Save**.

ملاحظات:
- المنتجات اللي لسه ملهاش سعر (القلوب والورد والمربعات) دخلت **Draft** (مش ظاهرة) لحد ما تحط سعرها وتخليها **Active**.
- رموز المنتجات (SKU) هي نفس اللي في لوحة التحكم. **متغيّرهاش**، لأن بيها الطلب بيتربط بالمنتج والمخزون عندنا.

## 5) رفع الثيم
1. **Online Store** ← **Themes** ← **Add theme** ← **Upload zip file** ← اختار `melty-shopify-theme.zip` ← **Upload**.
2. لما يخلص، جنب **Melty Desserts** اضغط **⋯** ← **Publish** ← **Publish**.
3. **Customize** لو عايز تغيّر النصوص أو الصور أو الألوان. أي خانة تسيبها فاضية بتاخد النص الجاهز بالعربي والإنجليزي.

(بديل لاحقاً: **Add theme** ← **Connect from GitHub** ← الريبو `melty_desserts` ← الفرع **shopify-theme**. الفرع ده بيتحدّث لوحده كل ما الكود يتغيّر.)

## 6) صفحتين: من نحن وتواصل معنا
1. **Online Store** ← **Pages** ← **Add page**: العنوان `About` ← من **Theme template** على اليمين اختار **about** ← **Save**.
2. **Add page** تاني: العنوان `Contact` ← **Theme template**: **contact** ← **Save**.
   (لو سيبت النص فاضي في صفحة About، الموقع بيعرض نبذة البراند الجاهزة بالعربي والإنجليزي.)

## 7) الدفع والتوصيل
1. **Settings** ← **Payments** ← **Manual payment methods** ← **Cash on Delivery (COD)** ← **Activate**.
2. InstaPay: **Manual payment methods** ← **Create custom payment method** ← الاسم `InstaPay`، وفي التعليمات اكتب رقم/لينك InstaPay ← **Activate**.
   (طلبات InstaPay بتظهر في لوحة التحكم "في انتظار الدفع" زي طلبات الموقع.)
3. **Settings** ← **Shipping and delivery** ← **General shipping rates** ← **Manage** ← اعمل منطقة **Egypt** وحط سعر التوصيل.

## 8) ربط الطلبات بلوحة التحكم (أهم خطوة)
1. **Settings** ← **Notifications** ← **Webhooks** ← **Create webhook**:
   - **Event:** Order creation
   - **Format:** JSON
   - **URL:** `https://melty-desserts.youssefmakboul53.workers.dev/api/shopify/webhook`
   - **Webhook API version:** أحدث واحدة ← **Save**.
2. تحت قائمة الـ webhooks هتلاقي سطر **"Your webhooks will be signed with ..."** — انسخ الكود اللي بعده.
3. افتح Cloudflare: **Workers & Pages** ← **melty-desserts** ← **Settings** ← **Variables and Secrets** ← **Add**:
   - Type: **Secret** — Name: `SHOPIFY_WEBHOOK_SECRET` — Value: الكود اللي نسخته ← **Save**.
   - **Add** تاني: Type: **Text** — Name: `SHOPIFY_SHOP_DOMAIN` — Value: عنوان متجرك اللي بينتهي بـ `.myshopify.com` ← **Save** / **Deploy**.
4. جرّب: اعمل طلب تجريبي من المتجر بالدفع عند الاستلام، وافتح لوحة التحكم ← **الطلبات**: هتلاقيه، ومصدره **Shopify**.
   لو منتج في الطلب رمزه مش معروف، الطلب بيتسجّل برضه ومعاه ملاحظة للموظفين بالمنتج الناقص.

## حدود لازم تعرفها
- **المخزون:** الطلب من Shopify بيخصم من مخزون لوحة التحكم. لكن لو منتج خلص عندنا، مش بيتقفل لوحده على Shopify: اقفله من Shopify (خلي المنتج Draft).
- **علبة الميكس:** بدل شاشة اختيار الأنواع اللي في موقعنا، Shopify بيعرض خانة "الميكس بتاعك" يكتب فيها الزبون الأنواع، وبتوصلك مع الطلب.
- **نقاط الولاء وأكواد الخصم** اللي في لوحة التحكم مش بتشتغل على Shopify. خصومات Shopify بتتعمل من **Discounts** في Shopify.
- **الدفع أونلاين (فيزا):** لو فعّلته في Shopify، الطلب بيظهر عندنا "دفع عند الاستلام" ومعاه ملاحظة إنه مدفوع على Shopify باسم بوابة الدفع.
- صفحة الدفع (Checkout) بتاعة Shopify نفسها: اسم المنتج فيها بيظهر بالإنجليزي، إلا لو ترجمته من تطبيق Shopify المجاني **Translate & Adapt**.
- لو غيّرت إعدادات الثيم من **Customize**، Shopify بيحفظها في فرع **shopify-theme** على GitHub، والتحديثات الجاية من الكود مش بتمسحها.

## للمطوّرين
- الثيم: `shopify-theme/` (Online Store 2.0, Liquid). تحديث الملف `shopify/products-import.csv` من الكتالوج الحالي: لوحة التحكم ← `/api/admin/shopify-products` (يحتاج صلاحية catalog.view).
- الطلبات: `src/app/api/shopify/webhook/route.ts` (HMAC) ← `public.import_shopify_order()` في `supabase/migrations/20261218100000_shopify_orders.sql`.
- مزامنة الثيم مع فرع `shopify-theme`: `.github/workflows/shopify-theme.yml`.
