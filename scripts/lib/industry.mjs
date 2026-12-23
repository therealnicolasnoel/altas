// One clean set of industry labels, from official activity codes (NACE / SIC / NAF), EU project topics and Innovate UK streams.
const NACE = {
  "01": "Agriculture & food", "02": "Agriculture & food", "03": "Agriculture & food", 10: "Food & drink", 11: "Food & drink", 13: "Textiles", 14: "Fashion", 15: "Fashion",
  20: "Materials & chemicals", 21: "Pharma & biotech", 22: "Materials & chemicals", 23: "Materials & chemicals", 24: "Materials & chemicals", 25: "Manufacturing", 26: "Electronics & hardware", 266: "Medical devices", 27: "Energy & electrical", 28: "Industrial machinery",
  29: "Automotive & mobility", 30: "Automotive & mobility", 303: "Aerospace", 31: "Manufacturing", 32: "Manufacturing", 325: "Medical devices", 33: "Manufacturing", 35: "Energy", 36: "Cleantech: water & waste", 37: "Cleantech: water & waste", 38: "Cleantech: water & waste", 39: "Cleantech: water & waste",
  41: "Construction", 42: "Construction", 43: "Construction", 45: "Retail & commerce", 46: "Retail & commerce", 47: "Retail & commerce", 49: "Transport & logistics", 50: "Transport & logistics", 51: "Aerospace", 52: "Transport & logistics", 53: "Transport & logistics",
  55: "Hotels & restaurants", 56: "Hotels & restaurants", 58: "Media", 582: "Software", 5821: "Gaming", 59: "Media", 60: "Media", 61: "Telecoms & internet", 62: "Software", 63: "Software", 64: "Financial services", 642: "Holding company", 65: "Insurance", 66: "Financial services", 68: "Real estate",
  69: "Consulting & business services", 70: "Consulting & business services", 71: "Engineering services", 72: "Research & development", 7211: "Pharma & biotech", 73: "Marketing & market research", 74: "Consulting & business services", 75: "Animal health",
  77: "Consulting & business services", 78: "Recruitment", 79: "Travel", 80: "Security services", 81: "Consulting & business services", 82: "Consulting & business services", 85: "Education", 86: "Healthcare", 87: "Healthcare", 88: "Healthcare", 90: "Arts & entertainment", 91: "Arts & entertainment", 92: "Arts & entertainment", 93: "Arts & entertainment", 94: "Membership organisation",
};
/** Labels that say little about what a company makes; project topics are preferred over these. */
export const VAGUE = new Set(["Consulting & business services", "Engineering services", "Research & development", "Holding company", "Manufacturing"]);
export function fromCode(code) {
  const c = String(code ?? "").replace(/\D/g, "");
  for (let n = 4; n >= 2; n--) if (c.length >= n && NACE[c.slice(0, n)]) return NACE[c.slice(0, n)];
  return null;
}

const TOPICS = [
  [/pharmacology|drug discovery/, "Pharma & biotech"], [/biotechnology|biological sciences/, "Pharma & biotech"], [/medical engineering|clinical medicine|basic medicine|health sciences/, "Healthcare & medical"],
  [/energy and fuels|electrochemistry/, "Energy"], [/robotics|mechatronics/, "Robotics"], [/artificial intelligence/, "Artificial intelligence"], [/aerospace|astronomy|astronautical/, "Aerospace"], [/vehicle engineering|transport/, "Automotive & mobility"],
  [/agriculture|food/, "Agriculture & food"], [/computer and information|telecommunications/, "Software"], [/environmental engineering|environmental sciences|climat/, "Climate & environment"],
  [/electronic engineering|semiconduct|\/optics/, "Electronics & hardware"], [/materials engineering|nanotech|chemical/, "Materials & chemicals"], [/manufacturing/, "Manufacturing"], [/civil engineering/, "Construction"],
];
export const fromTopic = (path) => TOPICS.find(([re]) => re.test(path))?.[1] ?? null;

const STREAMS = [
  [/ageing|life sciences|vaccine|drug|diagnos|health/i, "Healthcare & life sciences"], [/engineering biology/i, "Pharma & biotech"], [/^ai |artificial/i, "Artificial intelligence & data"], [/digital|quantum/i, "Software & digital tech"], [/clean growth|climate/i, "Clean energy & infrastructure"],
  [/life and land|agri/i, "Agriculture & food"], [/semiconductor/i, "Electronics & hardware"], [/manufactur|materials/i, "Manufacturing & materials"], [/creative/i, "Media & creative"], [/defence/i, "Defence & security"], [/transport|urban/i, "Mobility & urban systems"], [/financ.*transaction/i, "Fintech"],
];
/** Innovate UK's "sector" is often only a funding stream ("Responsive", "Strategy"): those return null. */
export const fromStream = (s) => STREAMS.find(([re]) => re.test(s ?? ""))?.[1] ?? null;
