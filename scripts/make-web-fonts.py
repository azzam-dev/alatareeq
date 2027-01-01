"""خطوط نسخة المتصفح: نفس `mobile/assets/fonts` وبكل حروفها، بصيغة WOFF2 وبدون تعليمات الشاشات القديمة (hinting، الجوالات ما تقراها).
٦٩٧ كيلو تصير ١٥٠. الاسم داخل الملف يتغير لأن رخصة الخط تحجز اسم «Plex» للملف الأصلي (OFL، بند ٣).

pip install fonttools brotli && python3 scripts/make-web-fonts.py
غيّرت خط؟ غيّر رقم النسخة (`V`) هنا وفي `mobile/src/ui/fonts.web.ts` و`mobile/vercel.json` و`mobile/public/support.css`: المتصفح يحفظ الملف باسمه.
"""
from fontTools import subset
from fontTools.ttLib import TTFont

V = 1
FILES = {400: '400Regular', 600: '600SemiBold', 700: '700Bold'}

for weight, name in FILES.items():
    options = subset.Options()
    options.layout_features = ['*']
    options.hinting = False
    options.notdef_outline = True
    options.name_IDs = ['*']
    options.drop_tables += ['meta']
    font = TTFont(f'mobile/assets/fonts/IBMPlexSansArabic_{name}.ttf')
    sub = subset.Subsetter(options)
    sub.populate(unicodes=font.getBestCmap().keys())
    sub.subset(font)
    for rec in font['name'].names:
        # حقوق النشر والرخصة (٠ و٧ و١٣ و١٤) تبقى مثل ما هي
        if rec.nameID in (1, 3, 4, 6, 16):
            rec.string = str(rec).replace('IBMPlexSansArabic', 'AlatareeqSans').replace('IBM Plex Sans Arabic', 'Alatareeq Sans')
    font.flavor = 'woff2'
    font.save(f'mobile/public/fonts/sans-{weight}.v{V}.woff2')
