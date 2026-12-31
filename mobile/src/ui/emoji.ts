import type { CategoryId } from '../../../src/core/types';

const EMOJI: Partial<Record<CategoryId, string>> = {
  pharmacy: '💊', grocery: '🛒', bookstore: '📚', fuel: '⛽', laundry: '👔', charging: '🔌', toys: '🧸', electronics: '💻', mobile: '📱',
  clothes: '👕', shoes: '👟', perfume: '🌸', jewelry: '💍', florist: '💐', gifts: '🎁', houseware: '🍽️', furniture: '🛋️', hardware: '🔧',
  sports: '⚽', pets: '🐾', bakery: '🥖', sweets: '🍬', cafe: '☕', restaurant: '🍴', atm: '🏧', bank: '🏦', clinic: '🩺', hospital: '🏥',
  optician: '👓', barber: '💈', beauty: '💅', carWash: '🚿', carParts: '⚙️', carRepair: '🛠️', post: '📮', tailor: '🧵', butcher: '🥩',
  mall: '🏬', gym: '🏋️', produce: '🥦', spices: '🌿', fish: '🐟', carpets: '🧶', curtains: '🪟', lighting: '💡', paint: '🎨', building: '🧱', garden: '🪴',
  kitchens: '🚰', cosmetics: '💄', bags: '👜', print: '🖨️', medicalSupplies: '🩹', tires: '🛞', carRental: '🚗', vet: '🐕',
};

/** رمز المحل على الخريطة، حسب أول فئة له */
export function emojiOf(categories: CategoryId[]): string {
  return EMOJI[categories[0]] ?? '📍';
}
