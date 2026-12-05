import { useState } from 'react';
import {
  Activity, Anchor, Atom, Axe, Badge, Blocks, Bomb, Castle, CircleDot, Compass,
  Crosshair, Crown, Dices, Disc, Eye, Flag, Flame, Footprints,
  Gamepad2, Gem, Globe, Hammer, Hexagon, Hourglass, Joystick, KeyRound,
  Layers, Leaf, MapPin, Mountain, Music2, Orbit, Paintbrush, Plane, Radar,
  RadioTower, Rocket, ScanLine, Shield, ShieldCheck, Ship, Skull,
  Sparkles, Star, Sun, Sword, Swords, Target, Timer, Trophy, Waves, Wind, Zap,
} from 'lucide-react';

const symbols = {
  rocketleague: Rocket, mobilelegends: Swords, starcraft: Orbit, starcraft2: Atom,
  wildrift: Waves, honorofkings: Crown, valorant: Crosshair, easportsfc: Trophy,
  rainbowsix: ShieldCheck, callofduty: RadioTower, pubg: Target, overwatch: Sun,
  dota2: Axe, counterstrike: Bomb, leagueoflegends: Gem, ageofempires: Hourglass,
  apexlegends: Mountain, brawlstars: Star, chess: Castle, deltaforce: Compass,
  eva: ScanLine, fighters: Flame, fortnite: Hammer, hearthstone: Disc,
  heroes: Hexagon, identityv: Eye, pubgmobile: Radar, rematch: Footprints,
  smash: CircleDot, tft: Layers, thefinals: Flag, warcraft: Skull,
  worldofwarcraft: Globe, marvelrivals: Sparkles, worldoftanks: Shield,
  trackmania: Timer, splatoon: Paintbrush, brawlhalla: Sword, geoguessr: MapPin,
  clashroyale: Badge, crossfire: Activity, teamfortress: Anchor, pokemon: Leaf,
  freefire: Zap, halo: Orbit, sideswipe: Wind, naraka: Swords, stormgate: Ship,
  tetris: Blocks, omegastrikers: Joystick, clashofclans: Hammer, osu: Music2,
  goals: Flag, deadlock: KeyRound, warthunder: Plane, tarkovarena: Radar,
  wildcard: Dices,
};

export default function GameIcon({ game }) {
  const [failedUrl, setFailedUrl] = useState('');
  if (game.imageUrl && game.imageUrl !== failedUrl) {
    return <img className="game-icon" src={game.imageUrl} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailedUrl(game.imageUrl)} />;
  }
  const Symbol = symbols[game.liquipediaWiki] || Gamepad2;
  return <Symbol className="game-icon game-symbol" aria-hidden="true" />;
}
