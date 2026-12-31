// Starting content for a small-vessel SMS. Every item is a draft the operator
// edits to match their own boat and work. Nothing here replaces the operator's
// own judgement, the Canada Shipping Act, 2001, or Transport Canada guidance.

export type ActivityKey =
  | "crew"
  | "passengers"
  | "towing"
  | "aquaculture"
  | "diving"
  | "cargo"
  | "survey"
  | "fishingGuests"
  | "night"
  | "remote"
  | "cold";

export const activities: { key: ActivityKey; label: string; hint: string }[] = [
  { key: "crew", label: "Crew transfers", hint: "Moving people to docks, sites or other vessels" },
  { key: "passengers", label: "Paying passengers", hint: "Water taxi, tours, charters" },
  { key: "fishingGuests", label: "Sport-fishing guests", hint: "Hooks, gaffs, guests moving on deck" },
  { key: "towing", label: "Towing or pushing", hint: "Barges, booms, disabled vessels" },
  { key: "aquaculture", label: "Aquaculture work", hint: "Net pens, longlines, cranes, hauling" },
  { key: "diving", label: "Dive support", hint: "Divers in the water from this vessel" },
  { key: "cargo", label: "Cargo or landing craft", hint: "Loading over a ramp or by crane" },
  { key: "survey", label: "Survey or research", hint: "Deploying gear over the side" },
  { key: "night", label: "Night operations", hint: "Running after dark" },
  { key: "remote", label: "Remote areas", hint: "Out of cell coverage, far from help" },
  { key: "cold", label: "Winter operations", hint: "Cold water, icing, short daylight" },
];

export interface HazardTemplate {
  key: string;
  title: string;
  description: string;
  likelihood: number; // 1–5
  severity: number; // 1–5
  controls: string[];
  when?: ActivityKey[]; // shown when any of these activities apply; empty = always
}

export const hazardLibrary: HazardTemplate[] = [
  {
    key: "mob",
    title: "Person overboard",
    description: "Crew or passenger falls into the water while working on deck, boarding or in rough weather.",
    likelihood: 3,
    severity: 5,
    controls: [
      "Lifejackets or PFDs worn on open deck",
      "Recovery means on board and practised (ladder, sling or parbuckle)",
      "Person-overboard drill run at least every season and with each new crew member",
      "No working alone on deck while under way",
    ],
  },
  {
    key: "cold-water",
    title: "Cold water immersion",
    description: "Cold shock and incapacitation within minutes in BC and Atlantic waters, year round.",
    likelihood: 2,
    severity: 5,
    controls: [
      "Immersion or float suits available for every person when conditions call for them",
      "Recovery plan assumes the person cannot help themselves",
      "Thermal protective aids in the first-aid kit",
    ],
  },
  {
    key: "fire",
    title: "Fire on board",
    description: "Engine room, electrical, galley or fuel fire.",
    likelihood: 2,
    severity: 5,
    controls: [
      "Extinguishers of the required type and number, inspected monthly and serviced yearly",
      "Fuel and battery systems maintained and free of leaks",
      "Fire drill run at least every season",
      "No smoking near fuel",
    ],
  },
  {
    key: "flooding",
    title: "Flooding or hull breach",
    description: "Water ingress from a fitting, hose, collision or grounding.",
    likelihood: 2,
    severity: 5,
    controls: [
      "Bilge pumps and high-water alarm tested before departure",
      "Through-hull fittings and hoses inspected on a schedule",
      "Damage control kit (plugs, patch) on board",
    ],
  },
  {
    key: "collision",
    title: "Collision or allision",
    description: "Contact with another vessel, a dock, a pen or a floating object.",
    likelihood: 2,
    severity: 4,
    controls: [
      "Proper lookout kept at all times",
      "Navigation lights and sound signals working",
      "Safe speed for traffic, visibility and debris",
      "Radar and AIS used where fitted",
    ],
  },
  {
    key: "grounding",
    title: "Grounding",
    description: "Striking bottom or a rock through navigation error or loss of power.",
    likelihood: 2,
    severity: 4,
    controls: [
      "Current charts and tide tables for the operating area",
      "Voyage planned before departure in unfamiliar water",
      "Depth sounder working",
    ],
  },
  {
    key: "weather",
    title: "Heavy weather",
    description: "Wind, sea state or reduced visibility beyond the vessel's limits.",
    likelihood: 3,
    severity: 4,
    controls: [
      "Marine forecast checked before each trip",
      "Written weather limits for this vessel and the master's authority to cancel",
      "Loose gear secured before departure",
    ],
  },
  {
    key: "machinery",
    title: "Loss of propulsion or steering",
    description: "Engine, fuel or steering failure leaving the vessel adrift.",
    likelihood: 3,
    severity: 3,
    controls: [
      "Planned maintenance followed and logged",
      "Clean fuel, filters changed on schedule, spare filters carried",
      "Anchor ready to deploy",
    ],
  },
  {
    key: "fuelling",
    title: "Fuelling and fuel spills",
    description: "Fire and pollution risk while taking fuel.",
    likelihood: 2,
    severity: 3,
    controls: [
      "Engines off, passengers ashore, no ignition sources while fuelling",
      "Spill kit on board",
      "Tank vents watched to prevent overfill",
    ],
  },
  {
    key: "slips",
    title: "Slips, trips and falls",
    description: "Wet decks, gear on deck, boarding and leaving the vessel.",
    likelihood: 4,
    severity: 2,
    controls: ["Non-slip deck surfaces kept clean", "Handholds at boarding points", "Deck kept clear of loose gear"],
  },
  {
    key: "fatigue",
    title: "Fatigue",
    description: "Long days, early starts and night work reducing alertness.",
    likelihood: 3,
    severity: 3,
    controls: ["Hours of rest planned and recorded", "Master may stand down a crew member who is unfit"],
  },
  {
    key: "co",
    title: "Carbon monoxide",
    description: "Exhaust gases entering the wheelhouse or cabin.",
    likelihood: 1,
    severity: 5,
    controls: ["CO alarm in enclosed spaces, tested monthly", "Exhaust system inspected"],
  },
  {
    key: "transfer",
    title: "Vessel-to-structure transfers",
    description: "People stepping between the vessel and a dock, pen or another vessel.",
    likelihood: 3,
    severity: 4,
    controls: [
      "Transfers only when the master says the vessel is secure",
      "One person at a time, hands free, lifejacket on",
      "Transfer stopped when sea state makes it unsafe",
    ],
    when: ["crew", "aquaculture"],
  },
  {
    key: "passenger-safety",
    title: "Passenger emergencies",
    description: "Passengers who do not know where safety equipment is or what to do.",
    likelihood: 3,
    severity: 4,
    controls: [
      "Safety briefing before departure on every trip",
      "Headcount before departure and on return",
      "Lifejackets for every passenger, including children's sizes",
    ],
    when: ["passengers", "fishingGuests"],
  },
  {
    key: "hooks",
    title: "Hooks, gaffs and fish handling",
    description: "Cuts and puncture injuries to guests and crew.",
    likelihood: 3,
    severity: 2,
    controls: ["Guests briefed on casting and landing fish", "First-aid kit stocked for puncture wounds"],
    when: ["fishingGuests"],
  },
  {
    key: "towline",
    title: "Towline failure and girting",
    description: "A parting line, snap-back, or the tow pulling the vessel over beam-on.",
    likelihood: 2,
    severity: 5,
    controls: [
      "Crew clear of the snap-back zone",
      "Quick release on the towing point, tested",
      "Tow plan made before connecting, including the towed vessel",
    ],
    when: ["towing"],
  },
  {
    key: "lifting",
    title: "Cranes, winches and heavy lifting",
    description: "Crush, entanglement and load drop during hauling and lifting.",
    likelihood: 3,
    severity: 4,
    controls: [
      "Lifting gear inspected and within its safe working load",
      "No one under a suspended load",
      "Emergency stop known to all crew",
    ],
    when: ["aquaculture", "cargo", "survey"],
  },
  {
    key: "stability",
    title: "Loading and stability",
    description: "Overloading or a shifting load reducing stability.",
    likelihood: 2,
    severity: 5,
    controls: [
      "Maximum load and passenger limits posted",
      "Cargo secured before departure",
      "Free surface and weight on deck watched while hauling",
    ],
    when: ["cargo", "aquaculture", "passengers"],
  },
  {
    key: "divers",
    title: "Divers in the water",
    description: "Propeller strike, lost diver or diver emergency at the surface.",
    likelihood: 2,
    severity: 5,
    controls: [
      "Diver-down flag (Code flag A) shown",
      "Propeller stopped near divers",
      "Diver recovery method practised",
    ],
    when: ["diving"],
  },
  {
    key: "night",
    title: "Reduced visibility at night",
    description: "Debris, unlit objects and other traffic harder to see.",
    likelihood: 3,
    severity: 4,
    controls: ["Reduced speed after dark", "Searchlight and deck lighting working", "Two people on watch where possible"],
    when: ["night"],
  },
  {
    key: "remote",
    title: "Far from help",
    description: "Delayed rescue and no cell coverage.",
    likelihood: 2,
    severity: 4,
    controls: [
      "Trip plan left ashore with expected return time",
      "VHF DSC radio registered with an MMSI; satellite messenger or EPIRB where needed",
      "Extra first-aid capacity on board",
    ],
    when: ["remote"],
  },
  {
    key: "icing",
    title: "Icing and winter conditions",
    description: "Ice build-up, frozen gear and short daylight.",
    likelihood: 2,
    severity: 4,
    controls: ["Ice removed from deck and superstructure", "Winter gear and spare heat on board"],
    when: ["cold"],
  },
];

export interface ProcedureTemplate {
  key: string;
  title: string;
  purpose?: string;
  who?: string;
  steps: string[];
  record?: string;
  when?: ActivityKey[];
}

export const emergencyProcedures: ProcedureTemplate[] = [
  {
    key: "mob",
    title: "Person overboard",
    purpose: "To get a person back on board as fast as possible, before cold water takes away their ability to help themselves.",
    who: "The first person to see it raises the alarm. The master takes charge of the vessel and the recovery.",
    steps: [
      "Shout “Person overboard, port/starboard side” and keep pointing at the person. One person does nothing but point and watch.",
      "Throw a lifebuoy or throwable device to them, and anything else that floats.",
      "Mark the position on the GPS (MOB button) and note the time.",
      "Turn the vessel to return. Approach from downwind, or into the sea, and stop the propeller before the person is alongside.",
      "Recover using the vessel's recovery method. Never send a second person into the water.",
      "Treat for cold water and shock: keep them lying flat, remove wet clothing, warm the core and get medical advice.",
      "If the person is not in sight within a minute, or cannot be recovered: Mayday on VHF channel 16 or DSC distress, and keep searching.",
    ],
    record: "Record the occurrence and report it (chapter 10). A person overboard is a reportable marine occurrence.",
  },
  {
    key: "fire",
    title: "Fire",
    purpose: "To raise the alarm, stop the fire spreading and protect people first.",
    who: "The master directs firefighting. Crew bring extinguishers and stand by to abandon.",
    steps: [
      "Raise the alarm and tell everyone on board where the fire is.",
      "Stop engines and shut off fuel and ventilation to a fire in the engine space.",
      "Fight the fire with the nearest suitable extinguisher only if it is small and you have a way out behind you.",
      "Close hatches, doors and vents to starve an enclosed fire. Do not open the space again until it has cooled.",
      "Turn the vessel so smoke and flame blow away from people.",
      "Lifejackets on. Prepare to abandon.",
      "If the fire is not out quickly: Mayday on VHF channel 16 or DSC distress.",
    ],
    record: "Recharge or replace any extinguisher used before the vessel sails again. Record and report the fire.",
  },
  {
    key: "flooding",
    title: "Flooding",
    purpose: "To find and stop water coming in, and keep the vessel afloat and under control.",
    who: "The master directs. Crew run the pumps and search for the source.",
    steps: [
      "Raise the alarm. Start all bilge pumps.",
      "Find the source: hull fittings, hoses, shaft seal, through-hulls, hatches.",
      "Plug, patch or close the valve if you can. Use the damage control kit if carried.",
      "Reduce speed and change heading if it reduces water coming in.",
      "Head for shallow water or the nearest safe haven if the vessel is still under control.",
      "Lifejackets on. Prepare to abandon.",
      "Pan-pan if the situation is under control, Mayday if it is not.",
    ],
    record: "Record what failed and how it was fixed. Do not sail again until the cause is repaired.",
  },
  {
    key: "abandon",
    title: "Abandon vessel",
    purpose: "To leave the vessel together, with the means to be found.",
    who: "Only the master gives the order to abandon.",
    steps: [
      "Master gives the order. Mayday sent with position and number of people.",
      "Lifejackets and immersion suits on.",
      "Take the grab bag, EPIRB or satellite messenger, handheld VHF and flares.",
      "Activate the EPIRB.",
      "Launch the liferaft or rescue device if carried, and keep it tied on until everyone is in.",
      "Leave from the windward side if you can. Stay together and keep out of the water as much as possible.",
      "Account for every person.",
    ],
  },
  {
    key: "collision",
    title: "Collision or grounding",
    purpose: "To protect people, find out the damage and get help before it is needed.",
    who: "The master.",
    steps: [
      "Stop the vessel. Check everyone on board for injuries.",
      "Check for water ingress and damage. Do not back off a grounding until you know the hull is intact.",
      "Check the other vessel and its people after a collision. Give help if you can do so safely.",
      "Show the correct signals and lights.",
      "Report by VHF. Pan-pan or Mayday as the situation needs.",
      "Note the time, position, weather and what happened while it is fresh.",
      "Report the occurrence to the TSB and Transport Canada afterwards.",
    ],
  },
  {
    key: "medical",
    title: "Serious injury or illness",
    purpose: "To give first aid and get the person to medical care quickly.",
    who: "The person with the highest first aid certificate on board treats. The master arranges help.",
    steps: [
      "Make the area safe, then give first aid.",
      "Call for help: VHF channel 16 or DSC, or 911 when in coverage. Ask for medical advice.",
      "Head for the nearest place an ambulance can meet the vessel.",
      "Keep the person warm and watched until handed over.",
      "Record what happened, the time and the treatment given.",
    ],
    record: "Restock the first aid kit. A serious injury is a reportable marine occurrence.",
  },
  {
    key: "power",
    title: "Loss of power or steering",
    purpose: "To keep the vessel out of danger while the fault is found.",
    who: "The master. The crew member responsible for machinery looks for the fault.",
    steps: [
      "Warn others with the correct signals and lights.",
      "Anchor if drifting toward danger and the depth allows.",
      "Find and fix the fault if it can be done safely.",
      "Use emergency steering if fitted.",
      "Call for a tow if needed. Pan-pan if there is a risk to the vessel or people.",
    ],
    record: "Record the fault and the repair.",
  },
  {
    key: "passengers",
    title: "Passenger evacuation",
    purpose: "To keep passengers calm, accounted for and ready to leave the vessel.",
    who: "The master gives orders. Each crew member takes charge of a group of passengers.",
    steps: [
      "Keep passengers calm and together. Speak clearly and give simple orders.",
      "Lifejackets on. Check each one is done up.",
      "Headcount against the passenger list.",
      "Assign a crew member to children and anyone who needs help.",
      "Follow the abandon vessel procedure if ordered.",
    ],
    when: ["passengers", "fishingGuests"],
  },
  {
    key: "tow",
    title: "Towing emergency",
    purpose: "To stop a tow from capsizing or dragging this vessel into danger.",
    who: "The master decides when to release the tow.",
    steps: [
      "Release or slip the tow if it puts the vessel at risk. Do not wait.",
      "Clear the crew from the snap-back zone.",
      "Warn other traffic of the drifting tow by VHF.",
      "Stand by the tow if it is safe to do so, and arrange recovery.",
    ],
    when: ["towing"],
  },
  {
    key: "diver",
    title: "Diver emergency",
    purpose: "To get a diver in trouble out of the water and to medical care.",
    who: "The dive supervisor and the master.",
    steps: [
      "Recover the diver using the practised method.",
      "Give first aid and oxygen if trained and carried.",
      "Call for help and request medical evacuation for suspected decompression illness.",
      "Keep the diver's equipment and dive profile for the medical team.",
    ],
    when: ["diving"],
  },
  {
    key: "spill",
    title: "Fuel or oil spill",
    purpose: "To stop pollution at the source and report it.",
    who: "The person fuelling stops the flow. The master reports.",
    steps: [
      "Stop the source. Close the nozzle, valve or vent.",
      "Contain with the spill kit. Keep oil out of the water.",
      "No smoking, no engines, no sparks until fumes clear.",
      "Report pollution to the Canadian Coast Guard (1-800-889-8852 in the Pacific region; check the number for your region).",
      "Record the amount, time and actions taken.",
    ],
  },
];

export const operatingProcedures: ProcedureTemplate[] = [
  {
    key: "predeparture",
    title: "Before departure",
    purpose: "To make sure the vessel, crew and conditions are fit for the trip before leaving the dock.",
    who: "The master, before every trip.",
    steps: [
      "Check the marine forecast against this vessel's weather limits. If it is outside them, do not go.",
      "Complete the pre-departure checklist (appendix A).",
      "Confirm every person on board is fit for duty.",
      "Leave a trip plan ashore for trips outside the usual area: route, times, people on board, and when to raise the alarm.",
      "Brief crew (and passengers) on safety equipment and emergency procedures.",
      "Count everyone on board.",
    ],
    record: "Record the pre-departure check.",
  },
  {
    key: "voyage",
    title: "Voyage planning and navigation",
    purpose: "To know the route, its dangers and its safe havens before setting out.",
    who: "The master.",
    steps: [
      "Use current charts, tide tables, Sailing Directions and Notices to Mariners for the area.",
      "Plan the route clear of hazards, with safe havens along the way.",
      "Allow for tide, current and daylight.",
      "Keep a proper lookout by sight and hearing at all times. Use radar and AIS where fitted.",
      "Monitor VHF channel 16 and any traffic channel required.",
      "Follow the Collision Regulations and local traffic rules.",
      "Reduce speed in restricted visibility and sound the right signals.",
    ],
  },
  {
    key: "dock",
    title: "Docking, mooring and anchoring",
    purpose: "To come alongside, tie up and anchor without hurting anyone or damaging the vessel.",
    who: "The master handles the vessel. Crew handle lines on the master's signal.",
    steps: [
      "Agree the plan and the signals before approaching.",
      "Fenders and lines ready before you need them.",
      "Never put a hand, foot or body between the vessel and the dock.",
      "Keep clear of lines under load.",
      "Anchor only where the holding, depth and swing room are good, with enough scope for the weather.",
      "Check the vessel is secure before leaving it.",
    ],
  },
  {
    key: "deck",
    title: "Working safely on deck",
    purpose: "To stop falls, crush injuries and people going overboard while working.",
    who: "Every person on deck. The master makes sure it is followed.",
    steps: [
      "Lifejacket or PFD worn on open deck when under way or working over the side.",
      "Non-slip footwear and gloves where needed.",
      "One hand for yourself, one for the boat.",
      "No one works alone on deck while under way without the wheelhouse knowing.",
      "Keep the deck clear of loose gear and lines.",
      "Stop the work if conditions get worse.",
    ],
  },
  {
    key: "radio",
    title: "Radio communications",
    purpose: "To be able to call for help and hear others when it matters.",
    who: "The master. Anyone operating the VHF holds a ROC-M.",
    steps: [
      "VHF radio operated by a person holding a ROC-M.",
      "DSC radio registered with an MMSI and connected to GPS.",
      "Radio check before departure.",
      "Know the Mayday, Pan-pan and Sécurité procedures. A card by the radio shows them.",
    ],
  },
  {
    key: "fuel",
    title: "Fuel transfer",
    purpose: "To fuel without fire or spills.",
    who: "The person fuelling, with the master's permission.",
    steps: [
      "Engines off, no smoking, no open flames, passengers ashore.",
      "Close ports, hatches and doors near the fill.",
      "Spill kit ready. Watch tank vents.",
      "Never leave the nozzle. Do not overfill.",
      "Wipe up any drips.",
      "Ventilate and check for fumes before restarting engines.",
    ],
  },
  {
    key: "weather",
    title: "Preparing for bad weather",
    purpose: "To decide early and be ready if the weather turns.",
    who: "The master. The master's decision to delay, divert or return is final.",
    steps: [
      "Check forecasts during the trip, not just before it.",
      "Secure loose gear and close openings.",
      "Lifejackets on for everyone on deck.",
      "Reduce speed and adjust heading to ease the motion.",
      "Decide early to delay, divert or return.",
    ],
  },
  {
    key: "rest",
    title: "Fitness for duty, fatigue, drugs and alcohol",
    purpose: "To make sure everyone working on board is fit to do so.",
    who: "Every person reports when they are not fit. The master decides who works.",
    steps: [
      "Plan work so each person gets the rest they need.",
      "Record hours of rest where required.",
      "No one works on board under the influence of alcohol, cannabis or drugs that affect judgement.",
      "Tell the master about any medication or condition that could affect your work.",
      "Stand down anyone unfit for duty.",
    ],
  },
  {
    key: "waste",
    title: "Garbage, sewage and waste oil",
    purpose: "To protect the water the vessel works on.",
    who: "Every person on board.",
    steps: [
      "Keep garbage on board for disposal ashore.",
      "Nothing plastic goes over the side.",
      "Dispose of waste oil and filters at an approved facility.",
      "Follow the sewage rules for the area.",
    ],
  },
  {
    key: "layup",
    title: "Lay-up and return to service",
    purpose: "To protect the vessel out of season and check it is fit before it works again.",
    who: "The ship manager.",
    steps: [
      "Follow the engine maker's lay-up steps.",
      "Remove or protect safety equipment.",
      "Before returning to service, inspect hull, machinery and safety equipment, and replace anything expired.",
      "Run a drill with the crew at the start of the season.",
    ],
    record: "Record the return-to-service inspection.",
  },
  {
    key: "night",
    title: "Night operations",
    purpose: "To work safely when you cannot see hazards or people in the water.",
    who: "The master.",
    steps: [
      "Navigation lights checked before dark.",
      "Deck lights that light the work without blinding the wheelhouse.",
      "Lifejackets with lights worn on deck.",
      "Slower speeds near shore, logs and other vessels.",
    ],
    when: ["night"],
  },
  {
    key: "remote",
    title: "Working in remote areas",
    purpose: "To be able to get help where there is no cell coverage and help is far away.",
    who: "The master and the shore contact.",
    steps: [
      "Trip plan with a shore contact, with a time to raise the alarm.",
      "Satellite messenger or EPIRB on board and registered.",
      "Extra fuel, food, water and first aid supplies.",
      "Check in with the shore contact at agreed times.",
    ],
    when: ["remote"],
  },
  {
    key: "cold",
    title: "Cold water and cold weather",
    purpose: "To protect people from cold shock and hypothermia, and the vessel from ice.",
    who: "The master.",
    steps: [
      "Immersion suits on board for everyone and checked.",
      "Dress for immersion, not the air temperature.",
      "Clear ice and snow from decks and the superstructure.",
      "Keep a warm space and dry clothing on board.",
    ],
    when: ["cold"],
  },
  {
    key: "towing",
    title: "Towing operations",
    purpose: "To tow without capsizing, girting or injuring anyone.",
    who: "The master.",
    steps: [
      "Plan the tow: route, weather, the towed vessel and its condition.",
      "Test the quick release before connecting.",
      "Keep crew clear of the towline and the snap-back zone while under load.",
      "Keep the towline at a safe angle. Never let it pull from the side.",
      "Agree communication with the towed vessel.",
    ],
    when: ["towing"],
  },
  {
    key: "lifting",
    title: "Lifting and hauling",
    purpose: "To lift and haul without overloading the gear or the vessel.",
    who: "The operator of the lifting gear.",
    steps: [
      "Check lifting gear and safe working load before use.",
      "Know how much the vessel can lift without losing stability.",
      "Agree signals between the operator and the deck.",
      "Keep everyone clear of suspended loads and lines under tension.",
    ],
    when: ["aquaculture", "cargo", "survey"],
  },
  {
    key: "cargo",
    title: "Loading and carrying cargo",
    purpose: "To keep the vessel stable and the load secure.",
    who: "The master.",
    steps: [
      "Never load beyond the vessel's capacity.",
      "Keep heavy items low and centred.",
      "Secure the load before leaving.",
      "Keep freeing ports and drains clear.",
    ],
    when: ["cargo", "aquaculture"],
  },
  {
    key: "dive",
    title: "Diving operations",
    purpose: "To support divers safely from the vessel.",
    who: "The dive supervisor and the master.",
    steps: [
      "Dive flag shown and other traffic warned.",
      "Propeller stopped when divers are near the vessel.",
      "A recovery method ready and practised.",
      "Track every diver in and out of the water.",
    ],
    when: ["diving"],
  },
  {
    key: "briefing",
    title: "Passenger safety briefing",
    purpose: "So every passenger knows what to do before anything goes wrong.",
    who: "The master or a crew member, before departure.",
    steps: [
      "Where the lifejackets are and how to put one on.",
      "Where the other safety equipment is.",
      "What to do in an emergency and who to listen to.",
      "Rules for moving around the vessel.",
    ],
    when: ["passengers", "fishingGuests"],
  },
];

export const drillTypes = [
  { key: "mob", label: "Person overboard" },
  { key: "fire", label: "Fire" },
  { key: "abandon", label: "Abandon vessel" },
  { key: "flooding", label: "Flooding" },
  { key: "medical", label: "Medical emergency" },
  { key: "passengers", label: "Passenger evacuation" },
];

export const predepartureChecklist = [
  "Marine forecast checked and within limits",
  "Fuel sufficient for trip plus reserve",
  "Engine oil and coolant checked",
  "Bilge dry; pumps and alarm tested",
  "Lifejackets on board for everyone",
  "Lifebuoy and heaving line in place",
  "Fire extinguishers charged and in place",
  "Navigation lights and horn working",
  "VHF radio checked",
  "First-aid kit stocked",
  "Trip plan left ashore (if required)",
];

export const reviewChecklist = [
  "Safety and environmental protection policy still accurate",
  "Ship manager and contact details current",
  "Crew roles, authority and communication still correct",
  "Hazard register reviewed; new hazards added",
  "Procedures match how the vessel actually works",
  "Emergency procedures practised this year",
  "Drills held as scheduled and recorded",
  "All crew familiarized and records signed",
  "Incidents and non-conformities closed out",
  "Maintenance carried out and recorded",
  "Superseded documents removed from the vessel",
  "Records kept for at least 5 years",
];

export function forActivities<T extends { when?: ActivityKey[] }>(items: T[], acts: ActivityKey[]): T[] {
  return items.filter((i) => !i.when || i.when.length === 0 || i.when.some((w) => acts.includes(w)));
}

export function riskLevel(score: number): "Low" | "Medium" | "High" {
  if (score >= 12) return "High";
  if (score >= 6) return "Medium";
  return "Low";
}
