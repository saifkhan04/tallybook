import type { CategoryColour, Period, RecurringKind } from './model.ts';

/** A category in the starter list, before it's saved. */
export interface CategoryTemplate {
  name: string;
  icon: string;
  colour: CategoryColour;
  subcategories: readonly string[];
  /** See `Category.recurring`; left out for categories that never repeat. */
  recurring?: RecurringKind;
}

/** A ready-made ledger: a name, a period and the categories it starts with. */
export interface LedgerTemplate {
  key: string;
  name: string;
  icon: string;
  colour: CategoryColour;
  period: Period;
  /** Category names from {@link STARTER_CATEGORIES}, in display order. */
  categories: readonly string[];
}

/** The shared starter category list. Everything here can be changed in the app later. */
export const STARTER_CATEGORIES: readonly CategoryTemplate[] = [
  {
    name: 'Bills',
    icon: 'receipt',
    colour: 'indigo',
    subcategories: ['Rent', 'Council tax', 'Energy', 'Water', 'Internet', 'Phone', 'Gym'],
    recurring: 'bill',
  },
  {
    name: 'Subscriptions',
    icon: 'repeat',
    colour: 'violet',
    subcategories: ['Amazon Prime', 'ChatGPT', 'Claude', 'Hinge', 'iCloud'],
    recurring: 'subscription',
  },
  {
    name: 'Dining',
    icon: 'wine',
    colour: 'teal',
    subcategories: ['Cafés', 'Restaurants', 'Fine dining', 'Pubs and bars'],
  },
  {
    name: 'Food on the go',
    icon: 'bag',
    colour: 'amber',
    subcategories: ['Delivery', 'Takeaway', 'Meal deals', 'Quick bites', 'Coffee to go'],
  },
  {
    name: 'Groceries',
    icon: 'cart',
    colour: 'green',
    subcategories: ['Supermarket', 'Local shop', 'Butcher', 'Alcohol'],
  },
  {
    name: 'Transport',
    icon: 'bus',
    colour: 'sky',
    subcategories: ['Buses', 'Trains and coaches', 'Taxi and Uber', 'Car rental', 'Fuel and parking'],
  },
  {
    name: 'Entertainment',
    icon: 'ticket',
    colour: 'pink',
    subcategories: ['Experiences', 'Theatre', 'Cinema', 'Sports events', 'Museums and sightseeing'],
  },
  {
    name: 'Gifts',
    icon: 'gift',
    colour: 'rose',
    subcategories: ['Flowers', 'Chocolates', 'Bags and accessories', 'Beauty and perfume', 'Clothes', 'Other'],
  },
  {
    name: 'Clothes',
    icon: 'shirt',
    colour: 'violet',
    subcategories: ['Garments', 'Outdoor wear', 'Indoor wear', 'Shoes', 'Accessories'],
  },
  {
    name: 'Self care',
    icon: 'sparkles',
    colour: 'pink',
    subcategories: ['Haircut', 'Skincare', 'Perfume', 'Dental', 'Pharmacy'],
  },
  {
    name: 'Home',
    icon: 'sofa',
    colour: 'orange',
    subcategories: ['Furniture', 'Kitchen', 'Bathroom', 'Household', 'Cleaning and laundry'],
  },
  {
    name: 'Electronics',
    icon: 'laptop',
    colour: 'slate',
    subcategories: ['Mobile', 'Laptop', 'TV', 'Speakers', 'Gaming consoles', 'Digital games'],
  },
  {
    name: 'Tech accessories',
    icon: 'plug',
    colour: 'cyan',
    subcategories: ['Cases and covers', 'Screen protectors', 'Power banks', 'Cables and chargers', 'Earphones'],
  },
  { name: 'Fitness', icon: 'dumbbell', colour: 'lime', subcategories: ['Equipment', 'Sportswear'] },
  { name: 'Charity', icon: 'heart', colour: 'rose', subcategories: [] },
  { name: 'Flights', icon: 'plane', colour: 'sky', subcategories: [] },
  { name: 'Accommodation', icon: 'bed', colour: 'indigo', subcategories: ['Hotel', 'Airbnb', 'Hostel'] },
  { name: 'Visa and documents', icon: 'id-card', colour: 'slate', subcategories: [] },
  { name: 'Food and drink', icon: 'utensils', colour: 'amber', subcategories: [] },
  {
    name: 'Shopping',
    icon: 'shopping-bag',
    colour: 'pink',
    subcategories: ['Souvenirs', 'Clothes', 'Gifts', 'Beauty', 'Duty free'],
  },
];

export const LEDGER_TEMPLATES: readonly LedgerTemplate[] = [
  {
    key: 'everyday',
    name: 'Everyday',
    icon: 'wallet',
    colour: 'indigo',
    period: 'month',
    categories: ['Bills', 'Subscriptions', 'Dining', 'Food on the go', 'Groceries', 'Transport', 'Entertainment'],
  },
  {
    key: 'life',
    name: 'Life',
    icon: 'heart',
    colour: 'violet',
    period: 'year',
    categories: ['Gifts', 'Self care', 'Charity', 'Subscriptions'],
  },
  {
    key: 'shopping',
    name: 'Shopping',
    icon: 'bag',
    colour: 'amber',
    period: 'year',
    categories: ['Clothes', 'Electronics', 'Tech accessories', 'Home', 'Fitness'],
  },
  {
    key: 'travel',
    name: 'Travel',
    icon: 'plane',
    colour: 'sky',
    period: 'year',
    categories: [
      'Flights',
      'Accommodation',
      'Visa and documents',
      'Transport',
      'Food and drink',
      'Entertainment',
      'Shopping',
    ],
  },
];

export function findLedgerTemplate(key: string): LedgerTemplate | undefined {
  return LEDGER_TEMPLATES.find((t) => t.key === key);
}
