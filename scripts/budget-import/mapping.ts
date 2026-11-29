/**
 * How Budget's ledgers, categories and subcategories map to Tally's, from the
 * import mapping agreed for the move. Names are matched after trimming spaces.
 * A subcategory of '' means "no subcategory"; '*' matches any subcategory.
 */

export type TallyLedger = 'Everyday' | 'Life' | 'Shopping' | 'Travel';

export interface Target {
  ledger: TallyLedger;
  category: string;
  subcategory: string | null;
  /** The name a recurring bill here gets, when its subcategory doesn't say it (Gym). */
  payment?: string;
}

type Rules = Record<string, Record<string, Record<string, Target>>>;

const to = (ledger: TallyLedger, category: string, subcategory: string | null = null, payment?: string): Target => ({
  ledger,
  category,
  subcategory,
  ...(payment ? { payment } : {}),
});

const RULES: Rules = {
  Everyday: {
    'Home Bills': {
      Rent: to('Everyday', 'Home & utilities', 'Rent'),
      'Council Tax': to('Everyday', 'Home & utilities', 'Council tax'),
      Water: to('Everyday', 'Home & utilities', 'Water'),
      Internet: to('Everyday', 'Home & utilities', 'Internet'),
      Phone: to('Everyday', 'Home & utilities', 'Phone'),
      Electric: to('Everyday', 'Home & utilities', 'Energy'),
      Fitness: to('Everyday', 'Home & utilities', null, 'Gym'),
      '': to('Everyday', 'Home & utilities'),
    },
    'Eating Out': {
      Restaurants: to('Everyday', 'Dining', 'Restaurants'),
      Cafe: to('Everyday', 'Dining', 'Cafés'),
      Alcohol: to('Everyday', 'Dining', 'Pubs and bars'),
      Deliveries: to('Everyday', 'Food on the go', 'Delivery'),
      'Take away': to('Everyday', 'Food on the go', 'Takeaway'),
      'Quick Eats': to('Everyday', 'Food on the go', 'Quick bites'),
      Coffee: to('Everyday', 'Food on the go', 'Coffee to go'),
      '': to('Everyday', 'Dining'),
    },
    Transport: {
      'Public Trans': to('Everyday', 'Transport', 'Trains and coaches'),
      Uber: to('Everyday', 'Transport', 'Taxi and Uber'),
      '': to('Everyday', 'Transport'),
    },
    Groceries: {
      'Tesco/sanisbury/aldi': to('Everyday', 'Groceries', 'Supermarket'),
      'Indian Store': to('Everyday', 'Groceries', 'Local shop'),
      'Local shop': to('Everyday', 'Groceries', 'Local shop'),
      Meat: to('Everyday', 'Groceries', 'Butcher'),
      Alcohol: to('Everyday', 'Groceries', 'Alcohol'),
      '': to('Everyday', 'Groceries'),
    },
    Entertainment: {
      Experiences: to('Everyday', 'Entertainment', 'Experiences'),
      Theatre: to('Everyday', 'Entertainment', 'Theatre'),
      Movies: to('Everyday', 'Entertainment', 'Cinema'),
      Sports: to('Everyday', 'Entertainment', 'Sports events'),
      '': to('Everyday', 'Entertainment'),
    },
  },
  // Budget's Shopping ledger is split by category between Life and Shopping.
  Shopping: {
    Gifts: {
      Bags: to('Life', 'Gifts', 'Bags and accessories'),
      'Skincare & Makeup': to('Life', 'Gifts', 'Beauty and perfume'),
      Perfumes: to('Life', 'Gifts', 'Beauty and perfume'),
      Flowers: to('Life', 'Gifts', 'Flowers'),
      Chocolates: to('Life', 'Gifts', 'Chocolates'),
      Clothes: to('Life', 'Gifts', 'Clothes'),
      General: to('Life', 'Gifts', 'Other'),
      '': to('Life', 'Gifts'),
    },
    'Self Care': {
      Perfumes: to('Life', 'Self care', 'Perfume'),
      'Skin care': to('Life', 'Self care', 'Skincare'),
      'Hair care': to('Life', 'Self care', 'Haircut'),
      Dental: to('Life', 'Self care', 'Dental'),
      Cleaning: to('Shopping', 'Home', 'Cleaning and laundry'),
      Laundry: to('Shopping', 'Home', 'Cleaning and laundry'),
      '': to('Life', 'Self care'),
    },
    Health: {
      Drugs: to('Life', 'Self care', 'Pharmacy'),
      '': to('Life', 'Self care', 'Pharmacy'),
    },
    Charity: { '': to('Life', 'Charity') },
    Furniture: {
      Tables: to('Shopping', 'Home', 'Furniture'),
      Storage: to('Shopping', 'Home', 'Furniture'),
      '': to('Shopping', 'Home', 'Furniture'),
    },
    Household: { '': to('Shopping', 'Home', 'Household') },
    Kitchen: {
      Utensils: to('Shopping', 'Home', 'Kitchen'),
      '': to('Shopping', 'Home', 'Kitchen'),
    },
    Bathroom: { '': to('Shopping', 'Home', 'Bathroom') },
    Clothes: { '': to('Shopping', 'Clothes') },
    Electronics: { '': to('Shopping', 'Electronics') },
    Sports: {
      Equipment: to('Shopping', 'Fitness', 'Equipment'),
      '': to('Shopping', 'Fitness'),
    },
  },
  Travel: {
    Transportation: {
      Flight: to('Travel', 'Flights'),
      Train: to('Travel', 'Transport', 'Trains and coaches'),
      Sub: to('Travel', 'Transport', 'Trains and coaches'),
      Bus: to('Travel', 'Transport', 'Buses'),
      '': to('Travel', 'Transport'),
    },
    Visa: { '': to('Travel', 'Visa and documents') },
    Hotels: {
      Hotel: to('Travel', 'Accommodation', 'Hotel'),
      Airbnb: to('Travel', 'Accommodation', 'Airbnb'),
      Hostel: to('Travel', 'Accommodation', 'Hostel'),
      '': to('Travel', 'Accommodation'),
    },
    // The total is enough for food while travelling.
    'Food & Drink': { '*': to('Travel', 'Food and drink') },
    Shopping: {
      Cosmetic: to('Travel', 'Shopping', 'Beauty'),
      '': to('Travel', 'Shopping'),
    },
  },
};

/** Where a Budget record goes in Tally, or undefined if there's no rule for it. */
export function mapCategory(ledger: string, category: string, subcategory: string | null): Target | undefined {
  const categories = RULES[ledger.trim()]?.[category.trim()];
  if (!categories) return undefined;
  return categories[(subcategory ?? '').trim()] ?? categories['*'];
}
