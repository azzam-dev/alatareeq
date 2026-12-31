import { describe, expect, it } from 'vitest';
import { driveAlert } from './compose';
import type { Place, Reminder, Target } from './types';

const place = (name: string, categories: Place['categories'] = []): Place => ({ id: name, name, lat: 0, lon: 0, categories, brands: [] });
const rem = (title: string, target: Target): Reminder => ({ id: title, title, target, trigger: 'pass', status: 'active', createdAt: 0 });
const dunkin: Target = { kind: 'brand', brandId: 'name:دانكن دونتس', label: 'دانكن دونتس' };
const grocery: Target = { kind: 'category', categories: ['grocery'] };

describe('تنبيه الطريق المختصر', () => {
  it('البراند باسمه اللي أكده المستخدم، والتأخير البسيط ما يطلع', () => {
    expect(driveAlert(place("Dunkin' - دانكن", ['cafe']), 1800, 20, [rem('دونات', dunkin), rem('قهوة', dunkin)])).toEqual({
      title: 'دانكن دونتس', sub: 'دونات، قهوة', spoken: 'دانكن دونتس بعد 1.8 كيلو. دونات، قهوة',
    });
  });
  it('دقيقة أو أكثر تطلع، ونوع المحل يبقى لو الاسم ما يوضحه', () => {
    expect(driveAlert(place('الرماية', ['grocery']), 700, 120, [rem('حليب', grocery)])).toEqual({
      title: 'بقالة · الرماية', sub: 'حليب · +2 د', spoken: 'بقالة الرماية بعد 700 متر، تحويلة دقيقتين. حليب',
    });
  });
  it('براند وفئة لنفس المحل: اسم المحل نفسه', () => {
    expect(driveAlert(place('بقالة النور', ['grocery']), 1000, 0, [rem('حليب', grocery), rem('قهوة', dunkin)]).title).toBe('بقالة النور');
  });
});
