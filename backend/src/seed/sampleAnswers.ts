import { addDays } from "@claimhub/shared";
import type { ProductKey } from "./catalog";

/** Seeded random numbers: the same seed always produces the same demo data. */
export const createRandom = (seed: number) => {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (min: number, max: number) => min + Math.floor(next() * (max - min + 1));
  return {
    next,
    int,
    chance: (probability: number) => next() < probability,
    pick: <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)],
    /** A round-ish money amount */
    amount: (min: number, max: number) => Math.round(int(min, max) / 10) * 10,
    shuffle: <T>(items: T[]): T[] => {
      const copy = [...items];
      for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [copy[i], copy[j]] = [copy[j], copy[i]];
      }
      return copy;
    },
  };
};

export type Random = ReturnType<typeof createRandom>;

export interface SampleDocument {
  key: string;
  kind: "pdf" | "image";
  name: string;
}

export interface SampleClaim {
  answers: Record<string, unknown>;
  /** Documents the customer uploads before submitting */
  documents: SampleDocument[];
}

/** Splits a total into a few line items that add up to it exactly. */
const splitAmount = (random: Random, total: number, labels: string[]) => {
  const count = Math.min(labels.length, random.int(1, 3));
  const chosen = random.shuffle(labels).slice(0, count);
  let remaining = total;
  return chosen.map((label, i) => {
    const share = i === count - 1 ? remaining : Math.round((remaining * random.int(30, 60)) / 100);
    remaining -= share;
    return { label, amount: share };
  });
};

const STREETS = ["Main Street", "Harbour Road", "Elm Avenue", "Station Road", "Kings Way", "Market Square", "Ring Road"];
const PEOPLE = ["Alex Turner", "Maria Lopez", "Chen Wei", "Fatima Zahra", "Peter Novak", "Laura Smith", "Kofi Mensah"];
const INSURERS = ["Atlas Insurance", "Bluewater Cover", "Crown Mutual", ""];
const plate = (random: Random) => `${String.fromCharCode(65 + random.int(0, 25))}${String.fromCharCode(65 + random.int(0, 25))}-${random.int(1000, 9999)}`;

/** Typical claim amounts per product; "high" amounts trigger senior approval. */
export const sampleAmount = (product: ProductKey, random: Random, options: { small?: boolean; high?: boolean } = {}) => {
  switch (product) {
    case "motor":
      return options.high ? random.amount(16000, 32000) : random.amount(800, 9000);
    case "home":
      if (options.small) return random.amount(150, 480);
      return options.high ? random.amount(16000, 40000) : random.amount(900, 12000);
    case "travel":
      return options.high ? random.amount(3200, 9000) : random.amount(80, 2800);
    case "health":
      return options.high ? random.amount(5500, 18000) : random.amount(120, 4800);
    case "thirdParty":
      return options.high ? random.amount(12000, 45000) : random.amount(1500, 9500);
  }
};

/** Realistic answers for one claim, matching the product's form. */
export const sampleClaim = (product: ProductKey, random: Random, incidentDate: string, amount: number, formVersion: number): SampleClaim => {
  switch (product) {
    case "motor": {
      const incidentType = random.pick(["collision", "collision", "collision", "theft", "vandalism", "weather"] as const);
      const otherPartyInvolved = incidentType === "collision" && random.chance(0.6);
      const towingCost = incidentType === "collision" ? Math.min(amount - 100, random.amount(80, 400)) : 0;
      const answers: Record<string, unknown> = {
        incidentDate,
        incidentType,
        location: `${random.int(1, 240)} ${random.pick(STREETS)}`,
        otherPartyInvolved,
        repairEstimate: amount - towingCost,
        towingCost,
        description: {
          collision: "Another car hit the rear of my vehicle at a junction. Bumper and boot lid are damaged.",
          theft: "My car was taken from outside my home overnight. Neighbours saw nothing unusual.",
          vandalism: "Both wing mirrors were broken and the paintwork scratched while parked on the street.",
          weather: "A fallen branch landed on the bonnet during the storm and cracked the windscreen.",
        }[incidentType],
      };
      if (incidentType === "theft" || incidentType === "vandalism") answers.policeReportNumber = `PR-${random.int(100000, 999999)}`;
      if (otherPartyInvolved) answers.otherPartyPlate = plate(random);
      if (formVersion >= 2) answers.vehicleDrivable = incidentType === "collision" ? random.pick(["yes", "no"]) : "yes";
      return {
        answers,
        documents: [
          { key: "damage_photos", kind: "image", name: "damage-front.png" },
          { key: "repair_estimate", kind: "pdf", name: "repair-estimate.pdf" },
          ...(incidentType === "theft" ? [{ key: "police_report", kind: "pdf" as const, name: "police-report.pdf" }] : []),
        ],
      };
    }

    case "home": {
      const cause = random.pick(["water", "water", "storm", "fire", "burglary"] as const);
      const items = splitAmount(random, amount, ["Kitchen flooring", "Sofa", "Television", "Laptop", "Ceiling repair", "Carpet", "Roof tiles", "Jewellery"]);
      return {
        answers: {
          incidentDate,
          cause,
          ...(cause === "burglary" && { policeReportNumber: `PR-${random.int(100000, 999999)}` }),
          description: {
            water: "A pipe burst under the kitchen sink and water spread into the living room.",
            storm: "Strong winds lifted several roof tiles and rain came into the upstairs bedroom.",
            fire: "A pan fire in the kitchen damaged the cupboards and left smoke damage in the hallway.",
            burglary: "The back door was forced open while we were away and electronics were taken.",
          }[cause],
          damagedItems: items.map((item) => ({ item: item.label, cost: item.amount })),
        },
        documents: [
          { key: "damage_photos", kind: "image", name: "damage.png" },
          { key: "receipts", kind: "pdf", name: "receipts.pdf" },
        ],
      };
    }

    case "travel": {
      const claimType = random.pick(["medical", "baggage", "baggage", "delay", "cancellation"] as const);
      const tripStart = addDays(incidentDate, claimType === "cancellation" ? random.int(5, 30) : -random.int(1, 5));
      const tripEnd = addDays(tripStart, random.int(4, 14));
      const expenses = splitAmount(random, amount, {
        medical: ["Hospital visit", "Medicine", "Taxi to clinic", "Follow-up appointment"],
        baggage: ["Replacement clothing", "Suitcase", "Toiletries", "Camera"],
        delay: ["Hotel night", "Meals", "Rebooking fee"],
        cancellation: ["Flights", "Hotel deposit", "Tour booking"],
      }[claimType]);
      return {
        answers: {
          tripStart,
          tripEnd,
          claimType,
          incidentDate,
          ...(claimType === "delay" && { delayHours: random.int(4, 30) }),
          expenses: expenses.map((e) => ({ expense: e.label, amount: e.amount })),
          details: claimType === "medical" ? "Treated at a local clinic after a fall." : "",
        },
        documents: [
          { key: "receipts", kind: "pdf", name: "receipts.pdf" },
          ...(claimType === "cancellation" ? [{ key: "booking", kind: "pdf" as const, name: "booking-confirmation.pdf" }] : []),
        ],
      };
    }

    case "health": {
      const treatmentType = random.pick(["outpatient", "outpatient", "inpatient", "dental", "pharmacy"] as const);
      const coveredByOtherInsurer = random.chance(0.2);
      const otherInsurerPaid = coveredByOtherInsurer ? Math.round(amount * 0.25) : 0;
      return {
        answers: {
          treatmentDate: incidentDate,
          treatmentType,
          providerName: random.pick(["City General Hospital", "Riverside Clinic", "Bright Smile Dental", "Westside Pharmacy"]),
          ...(treatmentType === "inpatient" && { nightsInHospital: random.int(1, 6) }),
          diagnosis: {
            outpatient: "Persistent back pain, examined and referred for physiotherapy.",
            inpatient: "Admitted with appendicitis; appendix removed by keyhole surgery.",
            dental: "Cracked molar treated with a crown.",
            pharmacy: "Three-month prescription for asthma inhalers.",
          }[treatmentType],
          billAmount: amount + otherInsurerPaid,
          coveredByOtherInsurer,
          ...(coveredByOtherInsurer && { otherInsurerPaid }),
        },
        documents: [
          { key: "medical_bill", kind: "pdf", name: "medical-bill.pdf" },
          ...(treatmentType === "inpatient" ? [{ key: "discharge_summary", kind: "pdf" as const, name: "discharge-summary.pdf" }] : []),
        ],
      };
    }

    case "thirdParty": {
      const injuries = random.chance(0.2);
      return {
        answers: {
          incidentDate,
          location: `${random.pick(STREETS)} roundabout`,
          description: "I misjudged the gap at the roundabout and drove into the side of the other car.",
          thirdPartyName: random.pick(PEOPLE),
          thirdPartyPlate: plate(random),
          thirdPartyInsurer: random.pick(INSURERS),
          injuries,
          ...(injuries && { injuryDetails: "The other driver reported neck pain and was checked at hospital." }),
          claimAmount: amount,
        },
        documents: [{ key: "accident_photos", kind: "image", name: "accident-scene.png" }],
      };
    }
  }
};
