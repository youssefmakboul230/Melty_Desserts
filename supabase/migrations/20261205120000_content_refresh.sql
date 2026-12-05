-- Brand copy refresh: Melty Desserts is a general dessert brand (chocolate, cookies, cookie pops, candy, dried fruits, gift boxes), not chocolate only.
-- The homepage now shows only the hero and offers; the old "brand intro" and "why choose us" blocks are retired (kept in the table, inactive).
update public.website_content set content = '{
    "en": {"eyebrow": "Melty Desserts", "title": "The Art of Fine Desserts", "subtitle": "Chocolates, cookies, candies and dried fruits, handcrafted and presented to make every moment feel special.", "cta": "Explore the collection"},
    "ar": {"eyebrow": "ميلتي ديزرتس", "title": "فنّ الحلويات الراقية", "subtitle": "شوكولاتة وكوكيز وكاندي وفواكه مجففة، تُصنع بإتقان وتُقدَّم بأناقة لتمنح كل لحظة طابعاً مميزاً.", "cta": "اكتشف المجموعة"}
  }' where key = 'home.hero';
update public.website_content set is_active = false where key in ('home.brand_intro', 'home.why_choose_us');
update public.website_content set content = '{
    "en": {"title": "About Melty Desserts", "body": "Melty Desserts is a premium dessert house. We create chocolates, cookies, cookie pops, candies, dried fruits and gift boxes, handcrafted and presented with care so every order feels special."},
    "ar": {"title": "عن ميلتي ديزرتس", "body": "ميلتي ديزرتس دار حلويات فاخرة. نصنع الشوكولاتة والكوكيز والكوكيز بوبس والكاندي والفواكه المجففة وبوكسات الهدايا، بصنعة متقنة وتقديم أنيق ليبدو كل طلب مميزاً."}
  }' where key = 'site.about';
update public.website_content set content = '{
    "en": {"about": "Fine desserts, handcrafted."},
    "ar": {"about": "حلويات راقية بصنعة متقنة."}
  }' where key = 'site.footer';
