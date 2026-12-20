// The village from #/night, low and out of focus behind the band. The ASHA's house
// stands a little further right here, so the band doesn't hide it.
// The spark's way to the ASHA's window: over the band on a wide screen, below it on a phone
const ARC = { wide: 'M300 690C380 -20 1080 -20 1180 684', tall: 'M300 690C430 400 1010 400 1180 684' }

export default function Village() {
  return (
    <div className="village" aria-hidden="true">
      <svg viewBox="0 44 1600 900" preserveAspectRatio="xMidYMax slice">
        <defs>
          <radialGradient id="bandGlow">
            <stop stopColor="#ffe496" stopOpacity=".62" />
            <stop offset=".4" stopColor="#ffc861" stopOpacity=".2" />
            <stop offset="1" stopColor="#ffc861" stopOpacity="0" />
          </radialGradient>
        </defs>
        <g className="soft">
          <circle className="hearth" cx="300" cy="700" r="250" fill="url(#bandGlow)" />
          <path className="land" d="M0 676C60 664 84 640 128 648S180 668 232 664 300 634 348 642 420 668 506 666 640 640 700 650 790 670 862 664 1010 648 1080 656 1180 628 1230 640 1330 668 1400 656 1520 634 1600 648V960H0Z" />
          <path className="near" d="M1350 728V598H1410V560H1484V598H1544V728Z" />
          <path className="pane dim" d="M1366 616h26v20h-26zM1366 656h26v20h-26zM1434 580h26v20h-26zM1434 616h26v20h-26zM1434 656h26v20h-26zM1502 616h26v20h-26zM1502 656h26v20h-26zM1430 694h34v34h-34z" />
          <circle className="wake" cx="1180" cy="692" r="190" fill="url(#bandGlow)" />
          <path className="near" d="M1112 668 1180 628 1248 668H1236V740H1124V668Z" />
          <path className="pane asha" d="M1164 682h34v26h-34z" />
          <path className="near" d="M0 742C220 716 420 748 660 738S1080 722 1290 728 1500 738 1600 726V960H0Z" />
          <path className="near" d="M168 664 302 586 436 664H412V784H192V664Z" />
          <path className="home" d="M268 678h64v50h-64z" />
          <path className="frame" d="M300 678v50M268 703h64" />
        </g>
        {Object.keys(ARC).map((k) => <path key={k} className={`arc ${k}`} fill="none" d={ARC[k]} />)}
        <g className="spark" opacity="0">
          <circle r="34" fill="url(#bandGlow)" />
          <circle r="6" fill="#fff7dc" />
        </g>
      </svg>
    </div>
  )
}
