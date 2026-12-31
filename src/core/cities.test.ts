import { describe, expect, it } from 'vitest';
import { cityAt, cityOf } from './cities';
import { tokenize } from './normalize';
import { cityInText, splitCity } from './parser';

describe('مدينة المكان', () => {
  it('محلات حقيقية من المشاوير التجريبية', () => {
    // جرير على شارع العليا
    expect(cityOf({ lat: 24.701797, lon: 46.680766 })).toBe('الرياض');
    // طريق الملك خالد في بريدة، أوله وآخره
    expect(cityOf({ lat: 26.379212, lon: 43.958302 })).toBe('بريدة');
    expect(cityOf({ lat: 26.320217, lon: 43.990626 })).toBe('بريدة');
  });
  it('المدن المتجاورة: الأقرب يغلب', () => {
    expect(cityOf({ lat: 26.084, lon: 43.99 })).toBe('عنيزة');
    expect(cityOf({ lat: 26.28, lon: 50.2 })).toBe('الخبر');
    expect(cityOf({ lat: 26.43, lon: 50.1 })).toBe('الدمام');
  });
  it('برا أي مدينة: بدون', () => {
    // الربع الخالي
    expect(cityOf({ lat: 20.5, lon: 50.5 })).toBeUndefined();
  });
});

describe('المدينة في الكلام', () => {
  it('كل أشكالها', () => {
    for (const s of ['في الباحة', 'بالباحة', 'منطقة الباحة', 'في منطقة الباحة', 'بمنطقة الباحة', 'محافظة الباحة']) {
      expect(cityAt(tokenize(s), 0), s).toMatchObject({ city: { name: 'الباحة' }, sure: true, words: tokenize(s).length });
    }
    expect(cityInText('بروست من بروست الصفا في بلجرشي بكرة')?.name).toBe('بلجرشي');
    expect(cityInText('ملحمة ببريدة')?.name).toBe('بريدة');
    expect(cityInText('مطعم في القصيم')?.name).toBe('بريدة');
  });
  it('كلمات لها معنى ثاني ما تنحسب مدينة', () => {
    for (const s of ['كريم للوجه', 'هدية في الخميس', 'خبز بكرة', 'الخبر', 'مطعم الطائف']) expect(cityInText(s), s).toBeNull();
  });
  it('آخر اسم المحل', () => {
    expect(splitCity('بروست الصفا الباحة')).toMatchObject({ name: 'بروست الصفا', city: { name: 'الباحة' } });
    expect(splitCity('هرفي خميس مشيط')).toMatchObject({ name: 'هرفي', city: { name: 'خميس مشيط' } });
    expect(splitCity('مطعم الطائف')).toEqual({ name: 'مطعم الطائف' });
    expect(splitCity('دانكن')).toEqual({ name: 'دانكن' });
  });
});
