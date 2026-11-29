// Borky's drawing, cut into the parts that borky.css moves.

// Inside one <svg>: the head's parts (.neck, .ear with its shadow .earsh, .eye, .snout, .tip, .jaw,
// .chin, .nose, .tongue with its shadow .tonguesh), the sound lines by the mouth (.bark) and by the ear
// (.hear), the z's, and what only the fold-in uses: the open book (.page) and the loose edges (.edge).
const ART = `
 <g transform="translate(-225.78397,-256.13215)"><g class="all">
  <g class="zzz z1"><text x="246" y="260" font-size="4.4" font-weight="700" font-family="inherit" fill="currentColor">z</text></g>
  <g class="zzz z2"><text x="248.5" y="259.5" font-size="3.6" font-weight="700" font-family="inherit" fill="currentColor">z</text></g>
  <g class="zzz z3"><text x="251" y="259" font-size="2.8" font-weight="700" font-family="inherit" fill="currentColor">z</text></g>
  <g class="head">
   <g class="dog">
   <g class="neck"><path class="ink" pathLength="1" style="fill:none;stroke:currentColor;stroke-width:1.4;stroke-linecap:round;stroke-linejoin:round" d="M 228.8984,281.53247 L 230.65997,269.02787 L 232.37455,256.85704"/></g>
   <g class="eye">
    <path class="sh" style="fill:none;stroke:#4b4b4b;stroke-width:1.4241;stroke-linecap:round;stroke-linejoin:round" d="m 239.22363,262.03588 c 0.79172,-0.72909 2.42298,-1.09404 4.02687,-0.29143"/>
    <path class="ink" pathLength="1" style="fill:none;stroke:currentColor;stroke-width:1.4241;stroke-linecap:round;stroke-linejoin:round" d="m 238.99526,262.20677 c 1.0229,-1.25344 2.42902,-1.72712 4.30076,-1.14102"/>
   </g>
   <g transform="matrix(2.1310644,0,0,2.4865309,207.45698,189.12532)" style="fill:none;stroke:currentColor;stroke-width:0.608181;stroke-linecap:round;stroke-linejoin:round">
    <path class="snout ink" pathLength="1" d="m 12.334532,27.252007 4.989399,0.0062 2.513275,1.799922 4.060586,-0.03269"/>
    <path class="tip" d="M 23.897792,29.025439 a 6.0543974,6.0543974 108.00289 0 1 -1.069047,3.289623 l -0.108478,0.165795"/>
    <path class="jaw ink" pathLength="1" d="M 22.720267,32.480857 l -6.653317,-0.03714"/>
   </g>
   <g class="chin"><path style="fill:none;stroke:currentColor;stroke-width:1.45;stroke-linecap:round" d="M 241.6968,269.7974 L 253.4949,276.7924"/></g>
   <g class="nose">
    <rect class="box" x="250" y="261.38992" width="12" height="10.6" fill="none"/>
    <path class="sh" style="fill:#2d2d2d;stroke:#2e2e2e;stroke-width:1.42;stroke-linecap:round;stroke-linejoin:round" d="m 257.32777,266.29529 0.40201,-4.45267 -3.33113,2.67696 z"/>
    <path class="ink" pathLength="1" style="fill:currentColor;stroke:currentColor;stroke-linecap:round;stroke-linejoin:round" d="M 258.21063,261.38992 L 255.39834,264.41058 L 255.39834,264.41058 L 257.34466,266.51062"/>
    <path class="crease" style="fill:none;stroke:currentColor;stroke-linecap:round" d="M 258.21063,261.38992 L 257.34466,266.51062"/>
   </g>
   <g class="noseleaf"><path class="ink" pathLength="1" style="fill:none;stroke:currentColor;stroke-width:1.42;stroke-linecap:round;stroke-linejoin:round" d="M 258.3847,261.2978 L 259.6,261.2978 L 259.6,269.8897 L 255.8754,269.8897"/></g>
   </g>
   <g class="dogear">
   <g class="earsh"><path class="sh" style="fill:#2d2d2d;stroke:#2e2e2e;stroke-width:1.4241;stroke-linecap:round;stroke-linejoin:round" d="m 233.80078,256.92891 -7.12622,13.92539 12.77434,0.80975 z"/></g>
   <g class="ear">
    <path class="ink" pathLength="1" style="fill:currentColor;stroke:currentColor;stroke-width:1.4241;stroke-linecap:round;stroke-linejoin:round" d="M 226.49595,270.85579 L 237.56297,269.06261 L 233.78115,256.85704"/>
    <path class="crease" style="fill:none;stroke:currentColor;stroke-width:1.4241;stroke-linecap:round" d="M 233.78115,256.85704 L 226.49595,270.85579"/>
   </g>
   <g class="earleaf"><path class="ink" pathLength="1" style="fill:none;stroke:currentColor;stroke-width:1.4241;stroke-linecap:round;stroke-linejoin:round" d="M 226.49595,270.85579 L 226.49595,256.85704 L 233.78115,257.913"/></g>
   <g style="fill:none;stroke:currentColor;stroke-width:1.42;stroke-linecap:round"><path class="edge eA" pathLength="30" d="M 0 0 h 30"/><path class="edge eB" pathLength="30" d="M 0 0 h 30"/><path class="edge eC" pathLength="30" d="M 0 0 h 30"/><path class="edge nA" pathLength="30" d="M 0 0 h 30"/><path class="edge nB" pathLength="30" d="M 0 0 h 30"/><path class="edge nC" pathLength="30" d="M 0 0 h 30"/><path class="edge nD" pathLength="30" d="M 0 0 h 30"/></g>
   </g>
   <g class="page" style="fill:none;stroke:currentColor;stroke-width:1.42;stroke-linecap:round;stroke-linejoin:round"><path class="pgrect ink" pathLength="1" d="M 226.49595,281.53247 V 256.85704 L 243.048,259.257 L 259.6,256.85704 V 281.53247 L 243.048,283.932 Z"/><path class="cover" d="M 224.2,258.6 V 285.6 H 261.9 V 258.6"/><path class="gutter" d="M 243.048,260 V 283.2"/><path class="pgedge pg1" pathLength="40" d="M 0 0 h 40"/><path class="pgedge pg2" pathLength="40" d="M 0 0 h 40"/><path class="pgedge pg3" pathLength="40" d="M 0 0 h 40"/><path class="pgedge pg4" pathLength="40" d="M 0 0 h 40"/><path class="pgedge pg5" pathLength="40" d="M 0 0 h 40"/><path class="pgedge pg6" pathLength="40" d="M 0 0 h 40"/><path class="pgedge pg7" pathLength="40" d="M 0 0 h 40"/><path class="ribbon" style="fill:#ff96dd;stroke:none" d="M 244.43,259.06 L 251.26,258.07 V 290.6 l -3.4,-2.6 l -3.43,2.6 z"/></g>
   <clipPath id="mouthclip" clipPathUnits="userSpaceOnUse"><path d="M 236,267.76 L 264,276.61 V 300 H 236 Z"/></clipPath>
   <g clip-path="url(#mouthclip)">
   <g class="tonguesh"><path class="sh" style="fill:#2d2d2d" d="m 134.21208,271.25371 7.0455,2.03927 a 1.1569435,1.1569435 50.393088 0 1 0.83023,1.00333 l 1.11013,11.83979 a 0.63583632,0.63583632 148.9134 0 1 -0.98107,0.59151 l -2.85142,-1.86474 a 0.85044022,0.85044022 173.28906 0 0 -1.08343,0.12748 l -2.5839,2.7329 a 0.51225104,0.51225104 20.629259 0 1 -0.88411,-0.33284 z" transform="matrix(0.9224489,0,0,0.92194114,120.89517,20.838816)"/></g>
   <g class="tongue">
    <path style="fill:#ff96dd" d="m 133.9323,270.88853 7.40872,2.34263 a 0.98012048,0.98012048 53.789659 0 1 0.68462,0.93507 l -0.006,10.47972 a 0.6038576,0.6038576 153.03991 0 1 -0.9592,0.48789 l -2.46765,-1.79597 a 1.0994781,1.0994781 179.76162 0 0 -1.30136,0.005 l -2.27796,1.68709 a 0.67806913,0.67806913 26.738712 0 1 -1.08163,-0.54492 z" transform="matrix(0.9224489,0,0,0.92194114,120.89517,20.838816)"/>
   </g>
   </g>
  </g>
  <g class="bark"><g transform="matrix(0.92303546,-0.17345229,0.17351664,0.92269313,109.42174,-15.918785)">
   <g class="wave w1"><path class="ink" pathLength="1" style="fill:none;stroke:currentColor;stroke-width:1.27792;stroke-linecap:round;stroke-linejoin:round" d="m 95.798181,334.73266 c 1.43504,-0.4968 2.39815,-1.85317 2.39827,-3.37752 1e-5,-0.14309 -0.009,-0.28606 -0.0255,-0.42812"/></g>
   <g class="wave w2">
    <path class="sh" style="fill:none;stroke:#2d2d2d;stroke-width:1.27792;stroke-linecap:round;stroke-linejoin:round" d="m 96.132482,337.43366 c 2.59872,-0.64775 4.423438,-2.99061 4.423438,-5.67954 2e-5,-0.15171 -0.007,-0.30337 -0.0176,-0.45463 l -6e-5,1e-5"/>
    <path class="ink" pathLength="1" style="fill:none;stroke:currentColor;stroke-width:1.27792;stroke-linecap:round;stroke-linejoin:round" d="m 96.042541,337.03471 c 2.59872,-0.64775 4.423439,-2.99061 4.423439,-5.67954 2e-5,-0.15171 -0.007,-0.30337 -0.0176,-0.45463 l -6e-5,1e-5"/>
   </g>
   <g class="wave w3">
    <path class="sh" style="fill:none;stroke:#2d2d2d;stroke-width:1.27792;stroke-linecap:round;stroke-linejoin:round" d="m 96.59472,340.16575 c 3.75745,-0.78345 6.45128,-4.10801 6.45137,-7.96189 -7e-5,-0.16061 -0.004,-0.32118 -0.0144,-0.48152 l 5e-5,1e-5"/>
    <path class="ink" pathLength="1" style="fill:none;stroke:currentColor;stroke-width:1.27792;stroke-linecap:round;stroke-linejoin:round" d="m 96.284851,339.31704 c 3.757449,-0.78345 6.451289,-4.10801 6.451379,-7.96189 -7e-5,-0.16061 -0.004,-0.32118 -0.0144,-0.48152 l 5e-5,1e-5"/>
   </g>
  </g></g>
  <g class="hear"><g transform="matrix(-0.92303546,0.17345229,-0.17351664,-0.92269313,375.03,553.12)">
   <g class="wave w1"><path class="ink" pathLength="1" style="fill:none;stroke:currentColor;stroke-width:1.27792;stroke-linecap:round;stroke-linejoin:round" d="m 95.798181,334.73266 c 1.43504,-0.4968 2.39815,-1.85317 2.39827,-3.37752 1e-5,-0.14309 -0.009,-0.28606 -0.0255,-0.42812"/></g>
   <g class="wave w2">
    <path class="ink" pathLength="1" style="fill:none;stroke:currentColor;stroke-width:1.27792;stroke-linecap:round;stroke-linejoin:round" d="m 96.042541,337.03471 c 2.59872,-0.64775 4.423439,-2.99061 4.423439,-5.67954 2e-5,-0.15171 -0.007,-0.30337 -0.0176,-0.45463 l -6e-5,1e-5"/>
   </g>
   <g class="wave w3">
    <path class="ink" pathLength="1" style="fill:none;stroke:currentColor;stroke-width:1.27792;stroke-linecap:round;stroke-linejoin:round" d="m 96.284851,339.31704 c 3.757449,-0.78345 6.451289,-4.10801 6.451379,-7.96189 -7e-5,-0.16061 -0.004,-0.32118 -0.0144,-0.48152 l 5e-5,1e-5"/>
   </g>
  </g></g>
 </g></g>
`;

// A new Borky. The classes pick what he does: see the states in borky.css ('idle', 'playing', 'sleep',
// 'listening', 'bark', 'pant', and 'sketch flat' or 'pop flat' for the two entrances; adding 'go' starts
// the ones that play once).
let made = 0;
export function newBorky(...classes) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '-1.0001 -0.9872 40.3776 32.1055');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', ['borky', ...classes].join(' '));
  // Each Borky needs his own mouth clip: a second one would otherwise point at the first one's, which
  // stops working when that one is hidden (the header's logo is, while the player is open).
  svg.innerHTML = ART.replaceAll('mouthclip', 'mouthclip' + ++made);
  return svg;
}
