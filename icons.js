// Sixteen-pixel sprites. One path per colour keeps repeated icons inexpensive.
const icon = (() => {
  const ink = {
    '#': '#1a2c41', W: '#ffffff', C: '#fff4cf', T: '#ecc07d',
    L: '#ffaba0', R: '#ff5658', D: '#cc3046',
    H: '#fff48a', Y: '#ffce36', O: '#ff902b', U: '#d96326',
    M: '#99ffca', E: '#39d590', F: '#129774',
    I: '#aff4ff', B: '#4dabff', J: '#2768c4',
    A: '#d6e6ee', S: '#95adc2', K: '#617996',
    V: '#dec8ff', P: '#a37afa', Q: '#6d46bc',
  };
  const sprites = {
    home: `
.......##..###..
......#LL###D#..
.....#LRRL#RD#..
....#LRRRRLRD#..
...#LRRDDRRLD#..
..#LRRD##DRRL#..
.#LRRD#CC#DRRL#.
#LRRD#CWWC#DRRD#
#DDD#CWWCCC#DDD#
.###CCCCCCCT###.
..#CC##CC##TT#..
..#C#BI##OU#T#..
..#C#JB##OU#T#..
..#CT##T#YU#T#..
..#TTTTT#UU#T#..
..############..`,
    shop: `
..############..
.#LRRWWWRRWWRR#.
.#RRRWWRRRWWRR#.
#LRRWWWRRWWWRRL#
#RRRWWWRRWWWRRR#
#RRRWWWRRWWWRRR#
#DDD#CC#D#CC#DD#
.##############.
.#TTTTTTTTTTTT#.
.#C#####C####C#.
.#C#IWB#C#BI#C#.
.#C#WBB#C#IB#C#.
.#C#####C#BB#C#.
.#CCCCCCC#YJ#C#.
.#TTTTTTT#JJ#T#.
.##############.`,
    records: `
......####......
..#####AA#####..
.#IB#AWWWAA#IB#.
.#BB#SSSSSS#BJ#.
.#BW########WJ#.
.#BWWWWWWWWWWJ#.
.#BW#WKKKKKWAJ#.
.#BWWWWWWWWWAJ#.
.#BW#WKKKKKWAJ#.
.#BWWWWWWWWWAJ#.
.#BW#WKKKWWWAJ#.
.#BWWWWWWWWWAJ#.
.#BWWWWWWWWWAJ#.
.#BAAAAAAAAAAJ#.
.#JJJJJJJJJJJJ#.
..############..`,
    coin: `
.....######.....
...##HHYYYY##...
..#HWWHHYYYYO#..
.#HWHOOOOOOYYO#.
.#WHOYYYHHOYYO#.
#YHOYHHHHYYOYYO#
#YHOHHUUWYYOYYO#
#YHOHUUUWYYOYYO#
#YHOYYUUWYYOYYO#
#YHOYYUUWYYOYYO#
#YYOYYHHYYYOYYU#
.#YYOYYYYYOYYU#.
.#OYOOOOOOYYOU#.
..#OYYYYYYYOU#..
...##OOOOOU##...
.....######.....`,
    settings: `
......####......
.....#WWAA#.....
..##.#WAAS#.##..
.#WA##AAAS##AA#.
.#WAAAAAASSSAS#.
..#AAS####SSS#..
##WAS#....#SSS##
#WAAS#....#SSSK#
#AASS#....#SSSK#
##ASS#....#SSK##
..#ASS####SSK#..
.#AASSSSSSSSSK#.
.#AS##SSSS##SK#.
..##.#SSSK#.##..
.....#KKKK#.....
......####......`,
    sound: `
................
.......##.......
......#IB#..##..
.....#IWB#...##.
....#IWBJ#.#..#.
.###IWBBJ#.##.##
#WI#IBBBJ#..#..#
#II#BBBBJ#..#..#
#IB#BBBBJ#..#..#
#BB#BBJBJ#..#..#
.###BJJBJ#.##.##
....#JJBJ#.#..#.
.....#JBJ#...##.
......#JJ#..##..
.......##.......
................`,
    muted: `
................
.......##.......
......#AS#......
.....#AWS#......
....#AWSK#......
.###AWSSK#......
#WA#ASSSK#.##.##
#AA#SSSSK#..###.
#AS#SSSSK#...#..
#SS#SSKSK#..###.
.###SKKSK#.##.##
....#KKSK#......
.....#KSK#......
......#KK#......
.......##.......
................`,
    calendar: `
...###....###...
...#A#....#A#...
.###S######S###.
#LR#A#LRRR#A#RR#
#RR###RRRR###RD#
#RRRRRRRRRRRRRD#
################
#WWWWWWWWWWWWWA#
#WWRRWWKKWWKKWA#
#WWRRWWKKWWKKWA#
#WWWWWWWWWWWWWA#
#WWRRWWKKWWKKWA#
#WWRRWWKKWWKKWA#
#WWWWWWWWWWWWWA#
.##############.
................`,
    sun: `
.......##.......
.......##.......
..##........##..
..##..####..##..
....##HHYY##....
....#HWWYYY#....
...#HWWHYYYO#...
##.#HHYYYYYO#.##
##.#HYYYYYYO#.##
...#YYYYYYOO#...
....#YYYYOO#....
....##OOOO##....
..##..####..##..
..##........##..
.......##.......
.......##.......`,
    heart: `
................
..####....####..
.#LLLL#..#LLLL#.
#LRWWRR##LRRRRR#
#LWWRRRRRRRRRRD#
#LWRRRRRRRRRRRD#
#LRRRRRRRRRRRDD#
#RRRRRRRRRRRRDD#
.#RRRRRRRRRRDD#.
..#RRRRRRRRDD#..
...#RRRRRRDD#...
....#RRRRDD#....
.....#RRDD#.....
......#DD#......
.......##.......
................`,
    power: `
.......#######..
......#HHHHYO#..
.....#HWWYYO#...
.....#HWYYO#....
....#HWYYO#.....
...#HHYYO######.
...#HYYYYYYYOO#.
..#HYYYYYYYOO#..
.#HYYYYYYYOO#...
.######YYOO#....
.....#YYOO#.....
.....#YOO#......
....#YOO#.......
....#OO#........
...#OO#.........
...##...........`,
    aim: `
.....#####...##.
...##LRRRR#.#B#.
..#LRRWWWRR#IB##
.#LRWWRRRWW#BBJ#
.#RWWRRRRR##.##.
#LRWRRWWW##WRD#.
#RRWRWWA##RWRD#.
#RWWRWR##RWWRD#.
#RWWRWRRRRWWRD#.
#RRWRWWRWWRWRD#.
#DRWRRWWWRRWRD#.
.#RRWRRRRRWRD#..
.#DRWWRRRWWD#...
..#DRRWWWRD#....
...##DDDDD#.....
.....#####......`,
    putt: `
.....##.........
.....#R##.......
.....#LRR##.....
.....#RRRRR##...
.....#RRR##.....
.....#D##.......
.....##.........
.....##.........
....#######.....
..##M##MMMM##...
.#MEE##EEEEEE#..
#MEE####EE##EE#.
#EEEEEEEE#WA#EF#
.#FEEEEEEE##EF#.
..##FFFFFFFF##..
....########....`,
    fitness: `
.........####...
........#V#VP#..
.......#VVP#PP#.
.......#VPPP#PQ#
........#PPPP#Q#
........#WQPPQ#.
.......#WAS#PQ#.
..##..#WAS####..
.#VP##WAS#..##..
#VPPP#AS#.......
.#VPPPQ#........
#V#PPPP#........
#PP#PPPQ#.......
.#PQ#QQQ#.......
..#QQ#Q#........
...####.........`,
    star: `
.......##.......
......#HH#......
......#HY#......
.....#HHYY#.....
.....#HYYY#.....
.####HYYYYY####.
#HHHHYYYYYYYYYO#
#HWWYYYYYYYYYOO#
.#HYYYYYYYYYOO#.
..#HYYYYYYYOO#..
...#YYYYYYOO#...
...#YYYYYYOO#...
..#YYYYOOYYOO#..
..#YYOO##OYYO#..
..#OO##..##OO#..
..###......###..`,
    wand: `
...........##...
....#.....#YH#..
...#H#..##YHH##.
..#HYH##YHYHHYY#
...#H#..#YYYYO#.
....#...#YYYOO#.
.......#HYOO##..
......#WB##.....
.....#WBJ#..#...
....#WBJ#..#Y#..
...#WBJ#..#YHY#.
..#WBJ#....#Y#..
.#WBJ#......#...
#IBJ#...........
#BJ#............
.##.............`,
    reset: `
................
.....######.....
...##MMMMEE##...
..#MMEEEEEEEE#..
###MEE#####EEF#.
#MEE##.....#EEF#
#MEE####...#EEF#
#MEEEEF#...#EEF#
#MEEF##....#EEF#
#MEF#......#EEF#
#EF#.......#EEF#
###..##...#EEF#.
.....#E###EEF#..
.....#EEEEEFF#..
......######....
................`,
    play: `
................
................
.##.....##......
.#W#....#W#.....
.#WW#...#WW#....
.#WWW#..#WWW#...
.#WWWW#.#WWWW#..
.#WWWWW##WWWWW#.
.#WWWWW##WWWWW#.
.#WWWW#.#WWWW#..
.#WWW#..#WWW#...
.#WW#...#WW#....
.#W#....#W#.....
.##.....##......
................
................`,
  };

  const paths = {};
  for (const [name, sprite] of Object.entries(sprites)) {
    const byColour = {};
    sprite.trim().split('\n').forEach((row, y) => {
      for (const { 0: run, index: x } of row.matchAll(/([A-Z#])\1*/g)) {
        const colour = ink[run[0]];
        byColour[colour] = (byColour[colour] || '') + `M${x} ${y}h${run.length}v1H${x}Z`;
      }
    });
    paths[name] = Object.entries(byColour)
      .map(([fill, d]) => `<path fill="${fill}" d="${d}"/>`).join('');
  }
  return (name, size = 24) =>
    `<svg class="pixel" width="${size}" height="${size}" viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true" xmlns="http://www.w3.org/2000/svg">${paths[name]}</svg>`;
})();
