-- Copy refinement: new hero headline/subtitle, cookie pops only (no plain cookies), no hero eyebrow.
update public.website_content set content = '{
    "en": {"eyebrow": "", "title": "Where Every Bite Melts into Elegance", "subtitle": "Chocolates, cookie pops, candy and dried fruits, crafted with care and wrapped in style for every occasion.", "cta": "Explore the collection"},
    "ar": {"eyebrow": "", "title": "حيث تذوب الأناقة في كل قضمة", "subtitle": "شوكولاتة وكوكيز بوبس وكاندي وفواكه مجففة، مصنوعة بعناية ومغلّفة بأناقة تناسب كل مناسبة.", "cta": "اكتشف المجموعة"}
  }' where key = 'home.hero';
update public.website_content set content = '{
    "en": {"title": "About Melty Desserts", "body": "Melty Desserts is a premium dessert house. We create chocolates, cookie pops, candy, dried fruits and gift boxes, crafted with care and presented beautifully so every order feels special."},
    "ar": {"title": "عن ميلتي ديزرتس", "body": "ميلتي ديزرتس دار حلويات فاخرة. نصنع الشوكولاتة والكوكيز بوبس والكاندي والفواكه المجففة وبوكسات الهدايا، بعناية وتقديم أنيق ليبدو كل طلب مميزاً."}
  }' where key = 'site.about';
