/** REST-06 is an owner-opt-in, persisted Kitchen Queue, not physical print evidence. */
export const restaurantKitchenEnabled=()=>process.env.OZZYL_RESTAURANT_ENABLED==='true'&&
 process.env.OZZYL_RESTAURANT_KITCHEN_ENABLED==='true';
