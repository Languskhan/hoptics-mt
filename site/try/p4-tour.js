// The guided tour on the Try page's CrowPanel 10.1": a pretend person using the P4 Console, step by step. Each step
// waits (ms of demo time), then taps / drags / types at console pixels (1024x600), and shows its caption. The tour
// stops the moment the visitor touches the radio. demo/p4/test.js plays it and saves each step as a PNG.
// MIT licence.
"use strict";
window.HX_P4_TOUR = [
  { wait: 1200, say: "Home: packets, repeaters, noise and uplinks at a glance, with every node around you on the radar." },
  { wait: 4200, tap: [48, 145], say: "Map: every node the console hears, where it is." },
  { wait: 3200, tap: [684, 347], say: "Holo Terrain: the valley in 3D, with the repeaters standing on it." },
  { wait: 3800, tap: [944, 152], say: "Taller hills, to see what blocks a signal." },
  { wait: 3200, tap: [944, 36], say: "Back to the map." },
  { wait: 1800, tap: [684, 412], say: "Reach: where a packet went. Which repeaters carried it and which observers heard it, on a map." },
  { wait: 4800, tap: [550, 98], say: "Who hears you: the links in both directions, and which ones only work one way." },
  { wait: 6000, tap: [927, 38], say: "" },
  { wait: 1800, tap: [48, 265], say: "Fleet: every contact with its signal over the last day." },
  { wait: 3000, tap: [894, 282], say: "Trace: the path to a repeater, hop by hop, with the signal at each hop." },
  { wait: 4200, tap: [895, 77], say: "" },
  { wait: 800, tap: [48, 325], say: "Chats: channels and direct messages." },
  { wait: 2000, tap: [230, 186], say: "The #smf channel." },
  { wait: 2200, tap: [556, 544], say: "Writing a message on the console's keyboard…" },
  { wait: 900, type: "Evening all, the console hears 14 repeaters tonight" },
  { wait: 1400, tap: [930, 312], say: "Sent. The console shows who heard it and how many hops it went." },
  { wait: 2600, tap: [77, 563], say: "" },
  { wait: 2600, tap: [48, 445], say: "Radio: noise floor, airtime, link quality and every packet as it arrives." },
  { wait: 3200, tap: [500, 480], say: "One packet's details: where it came from and how it got here." },
  { wait: 4200, tap: [895, 77], say: "" },
  { wait: 800, tap: [48, 385], say: "Region: the busiest repeaters across the whole mesh, from your region's server." },
  { wait: 3200, tap: [640, 208], say: "Ranked by signal instead of traffic." },
  { wait: 3000, tap: [48, 205], say: "Chasqui: a team on the mesh, no internet needed. This console is the command post." },
  { wait: 2600, tap: [330, 318], say: "Starting a team…" },
  { wait: 700, type: "Ridge Ops" },
  { wait: 900, tap: [990, 568], say: "Runners check in with their positions, markers and reports." },
  { wait: 7000, tap: [473, 148], say: "Roll call: who has answered." },
  { wait: 3600, say: "A runner calls for help, with their position." },
  { wait: 1800, tap: [795, 144], say: "Answered: the runner sees that the command post has their call." },
  { wait: 5000, tap: [48, 85], say: "That's the tour. Your turn: tap anything, or pick another radio." },
];
