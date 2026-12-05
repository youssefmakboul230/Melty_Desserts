-- Arabic hero headline: "قطعة" (piece) instead of "قضمة" (bite).
update public.website_content
set content = jsonb_set(content, '{ar,title}', '"حيث تذوب الأناقة في كل قطعة"')
where key = 'home.hero';
