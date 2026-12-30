import type { Course } from "../db/collections.js";

type SeedItem = [name: string, course: Course, description: string];

export const seedCategories = [
  ["wedding", "Wedding Catering", "Full-course feasts for akad, reception and holud."],
  ["corporate", "Corporate Catering", "On-time lunches and coffee breaks for teams."],
  ["birthday", "Birthday Party Catering", "Crowd-pleasing food for every age."],
  ["outdoor", "Outdoor Event Catering", "Grills and one-pot meals made for open air."],
  ["family", "Family Gathering Catering", "Home-style dishes without the kitchen work."],
] as const;

export const seedManagers = [
  {
    email: "manager.dhanmondi@caterpro.test",
    name: "Tanvir Hasan",
    business: {
      name: "Dhanmondi Dastarkhan",
      description: "Wedding and family kitchen known for slow-cooked kacchi.",
      phone: "+880 1700-000001",
      address: "Road 27, Dhanmondi, Dhaka",
      image: "/images/categories/wedding.webp",
    },
  },
  {
    email: "manager.gulshan@caterpro.test",
    name: "Nusrat Jahan",
    business: {
      name: "Gulshan Plate & Co.",
      description: "Office lunches, birthdays and garden events across Dhaka.",
      phone: "+880 1700-000002",
      address: "Gulshan Avenue, Dhaka",
      image: "/images/categories/corporate.webp",
    },
  },
] as const;

export interface SeedPackage {
  image: string;
  name: string;
  category: (typeof seedCategories)[number][0];
  manager: 0 | 1;
  price: number;
  minGuests: number;
  featured: boolean;
  summary: string;
  description: string;
  extras: string[];
  menu: SeedItem[];
}

export const seedPackages: SeedPackage[] = [
  {
    image: "royal-kacchi", name: "Royal Kacchi Feast", category: "wedding", manager: 0,
    price: 950, minGuests: 150, featured: true,
    summary: "Mutton kacchi cooked in sealed pots, with roast and borhani.",
    description: "Our most requested wedding menu. The kacchi is layered and sealed the same morning, then opened at your venue so it reaches the table hot.",
    extras: ["Serving staff: 1 for every 15 guests", "Crockery and table service included", "Setup starts 3 hours before the event"],
    menu: [
      ["Mutton Kacchi Biryani", "Main Course", "Chinigura rice, marinated mutton and potato, cooked in a sealed pot."],
      ["Chicken Roast", "Main Course", "Quarter chicken in a sweet onion and yoghurt gravy."],
      ["Jali Kabab", "Appetizer", "Egg-coated minced beef patties, fried crisp."],
      ["Garden Salad", "Side Dish", "Cucumber, tomato, onion and lime."],
      ["Shahi Firni", "Dessert", "Ground rice pudding with cardamom, set in clay bowls."],
      ["Borhani", "Beverage", "Spiced yoghurt drink with mint and mustard."],
    ],
  },
  {
    image: "classic-reception", name: "Classic Reception Dinner", category: "wedding", manager: 0,
    price: 780, minGuests: 100, featured: true,
    summary: "Polao, mutton rezala and firni, plated for a seated dinner.",
    description: "A lighter reception menu served in courses. Good for evening receptions where guests stay seated.",
    extras: ["Plated table service", "Crockery included", "Welcome drinks at the entrance"],
    menu: [
      ["Plain Polao", "Main Course", "Fragrant chinigura rice with ghee."],
      ["Mutton Rezala", "Main Course", "Mutton in a mild white gravy of yoghurt and cashew."],
      ["Fish Finger", "Appetizer", "Crumbed fish served with tartar sauce."],
      ["Mixed Vegetables", "Side Dish", "Seasonal vegetables tossed in butter."],
      ["Firni", "Dessert", "Chilled rice pudding in clay bowls."],
      ["Lemon Mint Cooler", "Beverage", "Fresh lime, mint and soda."],
    ],
  },
  {
    image: "boardroom-lunch", name: "Boardroom Lunch Box", category: "corporate", manager: 1,
    price: 380, minGuests: 20, featured: true,
    summary: "Individually packed lunches, delivered before the meeting ends.",
    description: "Balanced lunch boxes packed one per person, so a team can eat at the table without a buffet line.",
    extras: ["Delivered 30 minutes early", "Cutlery and napkin in every box", "Vegetarian boxes on request"],
    menu: [
      ["Grilled Chicken", "Main Course", "Boneless thigh with a pepper and garlic marinade."],
      ["Egg Fried Rice", "Main Course", "Light fried rice with egg and spring onion."],
      ["Stir-fried Vegetables", "Side Dish", "Broccoli, carrot and beans."],
      ["Chocolate Brownie", "Dessert", "One small square in each box."],
      ["Bottled Water", "Beverage", "500 ml per person."],
    ],
  },
  {
    image: "coffee-break", name: "Conference Coffee Break", category: "corporate", manager: 1,
    price: 220, minGuests: 30, featured: false,
    summary: "Coffee, tea and small bites for seminars and training days.",
    description: "A standing refreshment table with items people can hold in one hand between sessions.",
    extras: ["Table and linen included", "One attendant for refills", "Two service rounds"],
    menu: [
      ["Chicken Mini Sandwich", "Appetizer", "Soft bread with chicken mayo."],
      ["Vegetable Samosa", "Appetizer", "Two pieces with tamarind chutney."],
      ["Fruit Cup", "Dessert", "Cut seasonal fruit."],
      ["Butter Cookies", "Dessert", "Baked the same morning."],
      ["Coffee and Tea", "Beverage", "Served hot, with milk and sugar on the side."],
    ],
  },
  {
    image: "birthday-bash", name: "Birthday Bash Platter", category: "birthday", manager: 1,
    price: 480, minGuests: 40, featured: true,
    summary: "Mini burgers, fried chicken and a chocolate cake.",
    description: "A buffet that works for both adults and teenagers, with a two-kilogram chocolate cake included.",
    extras: ["2 kg chocolate cake included", "Buffet setup and clean-up", "Disposable tableware"],
    menu: [
      ["Mini Beef Burger", "Main Course", "Two-bite burgers with cheese."],
      ["Crispy Fried Chicken", "Main Course", "Two pieces per guest."],
      ["French Fries", "Side Dish", "Served with ketchup and garlic mayo."],
      ["Chocolate Cake", "Dessert", "Moist sponge with ganache."],
      ["Orange Juice", "Beverage", "Chilled, served in glasses."],
    ],
  },
  {
    image: "little-stars", name: "Little Stars Party", category: "birthday", manager: 1,
    price: 350, minGuests: 25, featured: false,
    summary: "Small portions and mild flavours for children's parties.",
    description: "Finger food sized for small hands, with mild seasoning. Parents get the same menu in larger portions.",
    extras: ["No nuts in any item", "Colourful paper tableware", "Setup in one hour"],
    menu: [
      ["Chicken Pepperoni Pizza", "Main Course", "Thin crust slices with mozzarella."],
      ["Chicken Nuggets", "Appetizer", "Baked, with a mild dip."],
      ["Fruit Skewers", "Side Dish", "Banana, grape and melon."],
      ["Vanilla Cupcake", "Dessert", "Topped with buttercream."],
      ["Mango Juice", "Beverage", "Served in small cups."],
    ],
  },
  {
    image: "garden-grill", name: "Garden Grill Evening", category: "outdoor", manager: 1,
    price: 650, minGuests: 50, featured: true,
    summary: "Kebabs and naan grilled at your venue.",
    description: "Our team brings the charcoal grill and cooks in front of your guests. Best for rooftops, gardens and resorts.",
    extras: ["Live grill with two cooks", "Needs open space of 10 x 10 feet", "Rain date can be arranged"],
    menu: [
      ["Chicken Tikka Kebab", "Main Course", "Charcoal-grilled, with mint chutney."],
      ["Beef Seekh Kebab", "Main Course", "Minced beef with green chilli and coriander."],
      ["Butter Naan", "Side Dish", "Baked fresh through the evening."],
      ["Grilled Corn", "Side Dish", "With lime and chilli salt."],
      ["Kulfi", "Dessert", "Milk ice cream on a stick."],
      ["Fresh Lime Soda", "Beverage", "Sweet or salted."],
    ],
  },
  {
    image: "khichuri-picnic", name: "Khichuri Picnic Pot", category: "outdoor", manager: 0,
    price: 320, minGuests: 40, featured: false,
    summary: "Bhuna khichuri and beef, made for picnics and rainy days.",
    description: "One-pot food that stays hot and travels well. We deliver in insulated containers with everything needed to serve.",
    extras: ["Insulated containers", "Disposable plates and spoons", "Delivery up to 40 km from Dhaka"],
    menu: [
      ["Bhuna Khichuri", "Main Course", "Roasted moong dal and rice with whole spices."],
      ["Beef Bhuna", "Main Course", "Slow-cooked until the gravy turns dark."],
      ["Fried Egg", "Side Dish", "One per guest."],
      ["Mango Pickle", "Side Dish", "Tangy homemade achar."],
      ["Bottled Water", "Beverage", "500 ml per person."],
    ],
  },
  {
    image: "ghoroa-table", name: "Ghoroa Bangla Table", category: "family", manager: 0,
    price: 420, minGuests: 20, featured: true,
    summary: "Rice, ilish, dal and five bhortas, the way home tastes.",
    description: "Everyday Bengali food, cooked in small batches. A favourite for Pohela Boishakh and visits from relatives abroad.",
    extras: ["Five kinds of bhorta", "Served family style", "Mustard oil cooking"],
    menu: [
      ["Steamed Rice", "Main Course", "Plain nazirshail rice."],
      ["Ilish Curry", "Main Course", "Hilsa in a light mustard gravy."],
      ["Bhorta Selection", "Side Dish", "Potato, aubergine, lentil, dried fish and tomato."],
      ["Thick Dal", "Side Dish", "Red lentils finished with garlic."],
      ["Payesh", "Dessert", "Rice pudding with date molasses."],
    ],
  },
  {
    image: "sunday-dawat", name: "Friday Dawat Special", category: "family", manager: 0,
    price: 560, minGuests: 25, featured: false,
    summary: "Polao, roast and beef for a proper family invitation.",
    description: "The classic dawat spread for engagements, aqiqah and Friday lunches, delivered ready to serve.",
    extras: ["Delivered hot in serving dishes", "Dishes collected the next day", "One server on request"],
    menu: [
      ["Polao", "Main Course", "Chinigura rice with fried onion."],
      ["Chicken Roast", "Main Course", "Sweet and rich wedding-style roast."],
      ["Beef Curry", "Main Course", "Tender beef in a spiced gravy."],
      ["Green Salad", "Side Dish", "Freshly cut with lime."],
      ["Misti Doi", "Dessert", "Sweet yoghurt set in clay pots."],
    ],
  },
];
