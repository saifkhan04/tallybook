/**
 * How Budget's ledgers, categories and subcategories map to Tally's, from the
 * import mapping agreed for the move. Names are matched after trimming spaces.
 * A subcategory of '' means "no subcategory"; '*' matches any subcategory.
 */

export type TallyLedger = 'Everyday' | 'Giving' | 'Shopping' | 'Travel';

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
      Rent: to('Everyday', 'Utilities', 'Rent'),
      'Council Tax': to('Everyday', 'Utilities', 'Council tax'),
      Water: to('Everyday', 'Utilities', 'Water'),
      Internet: to('Everyday', 'Utilities', 'Internet'),
      Phone: to('Everyday', 'Utilities', 'Phone'),
      Electric: to('Everyday', 'Utilities', 'Energy'),
      Fitness: to('Everyday', 'Utilities', null, 'Gym'),
      '': to('Everyday', 'Utilities'),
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
  // Budget's Shopping ledger is split by category between Giving and Shopping.
  // Budget doesn't say who a gift was for, so past gifts go to Partner.
  Shopping: {
    Gifts: {
      Bags: to('Giving', 'Partner', 'Bags and accessories'),
      'Skincare & Makeup': to('Giving', 'Partner', 'Beauty and perfume'),
      Perfumes: to('Giving', 'Partner', 'Beauty and perfume'),
      Flowers: to('Giving', 'Partner', 'Flowers'),
      Chocolates: to('Giving', 'Partner', 'Chocolates'),
      Clothes: to('Giving', 'Partner', 'Clothes'),
      General: to('Giving', 'Partner', 'Other'),
      '': to('Giving', 'Partner'),
    },
    'Self Care': {
      Perfumes: to('Shopping', 'Self care', 'Perfume'),
      'Skin care': to('Shopping', 'Self care', 'Skincare'),
      'Hair care': to('Shopping', 'Self care', 'Haircut'),
      Dental: to('Shopping', 'Self care', 'Dental'),
      Cleaning: to('Shopping', 'Home', 'Cleaning and laundry'),
      Laundry: to('Shopping', 'Home', 'Cleaning and laundry'),
      '': to('Shopping', 'Self care'),
    },
    Health: {
      Drugs: to('Shopping', 'Self care', 'Pharmacy'),
      '': to('Shopping', 'Self care', 'Pharmacy'),
    },
    Charity: { '': to('Giving', 'Charity') },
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
