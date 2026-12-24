import type { CSSProperties, Ref } from "react";
import type { Country } from "./answer-parts.types";

const looks = { front: [0, 0], left: [-10, -4], top: [0, -10], right: [10, -4], field: [0, 9], reading: [6, -5] };
const expressions = {
  idle: ['M77 92Q87 85 97 90M172 90Q182 85 192 92', 'M117 138Q134 157 152 138'],
  curious: ['M71 85Q84 72 98 80M170 93Q181 86 193 94', 'M122 141Q137 148 149 134'],
  attentive: ['M78 98Q88 93 99 98M170 98Q181 93 191 98', 'M123 147Q135 153 146 147'],
  excited: ['M74 83Q87 68 102 80M167 80Q182 68 195 83', 'M111 135Q134 140 158 135C154 175 115 175 111 135Z'],
  thinking: ['M73 79Q85 68 99 78M168 79L192 73', 'M128 148Q137 139 146 145'],
  happy: ['M74 91Q84 79 97 86M172 86Q185 79 195 91', 'M110 135Q135 144 159 135C150 174 119 174 110 135Z'],
  concerned: ['M74 98Q91 97 103 83M166 83Q178 97 195 98', 'M118 152Q134 133 151 152']
};
export type Gaze = keyof typeof looks;
export type Expression = keyof typeof expressions;

export function Mascot({ expression, gaze, asking, ref }: {
  expression: Expression;
  gaze: Gaze;
  asking: boolean;
  ref: Ref<HTMLDivElement>;
}) {
  const [brows, mouth] = expressions[expression], [dx, dy] = looks[gaze];
  const proud = expression === 'happy', excited = expression === 'excited', grin = proud || excited;
  const motion = excited ? "hop" : expression === "idle" ? "float" : "";
  const face = {
    brows, mouth, open: !proud, proud, grin, glasses: expression === "thinking",
    rx: excited ? 14 : 11, ry: excited ? 19 : expression === "attentive" ? 12 : 15,
    fill: grin ? "#12304A" : "none"
  };
  return (
    <div className={`guide ${expression} ${motion}`} ref={ref} aria-hidden="true"
      style={{ "--dx": dx + "px", "--dy": dy + "px" } as CSSProperties}>
      <div className="traveller">
        <svg className="mascot" viewBox="0 0 320 232" fill="none" stroke="#12304A" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round">
          <ellipse className="ground" cx="144" cy="222" rx="89" ry="7" fill="#DFEBF6" stroke="none" />
          <g className="cloud">
            <path d="M62 198C-2 198-11 107 47 96C41 38 107 14 137 57C166 0 248 23 243 91C294 98 294 198 223 198Z" fill="#DCEEFF" />
            <path d="M61 181C21 181 7 147 24 119Q32 103 51 99C45 42 107 21 137 62C169 4 245 30 239 94C285 103 279 180 225 181Z" fill="white" stroke="none" />
            <path d="M47 96Q59 93 69 96M137 57Q143 66 144 75M243 91L232 90" />
            <path d="M65 77Q69 60 88 56M170 48Q182 40 198 43" stroke="#E2F1FF" strokeWidth="7" />
            <g stroke="none" fill="#FFB3A4">
              <ellipse cx="75" cy="143" rx="15" ry="8" />
              <ellipse cx="194" cy="143" rx="15" ry="8" />
            </g>
            <path d={face.brows} strokeWidth="5.5" />
            <g className="eyes">
              {face.open && <>
                <g className="pupils" stroke="none" fill="#12304A">
                  <ellipse cx="89" cy="119" rx={face.rx} ry={face.ry} />
                  <ellipse cx="180" cy="119" rx={face.rx} ry={face.ry} />
                  <circle cx="86" cy="114" r="3.8" fill="white" />
                  <circle cx="177" cy="114" r="3.8" fill="white" />
                </g>
              </>}
              {face.proud && <>
                <path d="M77 123Q89 101 101 123M168 123Q180 101 192 123" strokeWidth="8" />
              </>}
            </g>
            {face.glasses && <>
              <g strokeWidth="5.5">
                <circle cx="89" cy="119" r="29" />
                <circle cx="180" cy="119" r="29" />
                <path d="M118 117Q134 104 151 117M60 114L45 109M209 114L224 109" />
                <path d="M69 115L78 105M160 115L169 105" stroke="#A2CAEF" strokeWidth="4" />
              </g>
            </>}
            <path d={face.mouth} fill={face.fill} strokeWidth="6" />
            {face.grin && <>
              <path d="M122 153Q134 145 147 153Q135 165 122 153Z" fill="#FF9789" stroke="none" />
            </>}
            <path d="M84 187C74 165 47 175 46 192C45 208 66 212 78 204Q88 201 87 192" fill="white" />
            <path d="M60 203L60 198M72 205L72 200" strokeWidth="3.5" />
            <g className="gavel">
              <rect x="216" y="83" width="16" height="105" rx="8" fill="#C57232" />
              <path d="M222 111V139" stroke="#FFCA75" strokeWidth="4" />
              <rect x="211" y="91" width="26" height="13" rx="5" fill="#FFB020" />
              <rect x="182" y="51" width="84" height="43" rx="9" fill="#F59A19" />
              <rect x="184.5" y="53.5" width="79" height="29" rx="6" fill="#FFC13B" stroke="none" />
              <rect x="189" y="47" width="13" height="51" rx="5" fill="#FFDA68" strokeWidth="4" />
              <rect x="246" y="47" width="13" height="51" rx="5" fill="#FFDA68" strokeWidth="4" />
              <path d="M212 63H230M237 63H238" stroke="#FFF2B6" strokeWidth="6" />
            </g>
            <path d="M210 175C189 163 202 140 218 147C228 134 249 152 242 169C239 181 221 186 210 175Z" fill="white" />
            <path d="M218 147L225 153M210 157L217 163" strokeWidth="3.5" />
            {face.proud && <>
              <path className="glint" d="M292 112Q295 134 312 137Q295 139 292 160Q289 139 272 137Q289 134 292 112ZM271 151Q273 161 282 163Q273 165 271 175Q269 165 260 163Q269 161 271 151Z" fill="#FFD14E" stroke="#E78B0F" strokeWidth="2.5" />
            </>}
          </g>
          {asking && <>
            <path d="M34 29Q36 45 48 47Q36 49 34 65Q32 49 20 47Q32 45 34 29Z" fill="#FFCE51" stroke="#E79C17" strokeWidth="2.5" />
            <path d="M60 21V33M54 27H66M288 31V47M280 39H296" stroke="#EEA116" strokeWidth="4" />
          </>}
        </svg>
      </div>
    </div>
  );
}

export type Topic = "value" | "trend" | "diff";
export function QuestionIcon({ topic }: { topic: Topic }) {
  return (
    <span className="cardtop">
      <svg width="74" height="58" viewBox="0 0 78 60" stroke="#12304A" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" fill="none" aria-hidden="true">
        {topic === "value" && <>
          <g transform="rotate(-7 34 32)">
            <rect x="8" y="12" width="48" height="40" rx="7" fill="#80B5EC" />
            <rect x="8" y="9" width="48" height="40" rx="7" fill="white" />
            <path d="M8 22V16Q8 9 15 9H49Q56 9 56 16V22Z" fill="#FF8772" />
            <path d="M20 5V14M43 5V14M17 30H21M29 30H33M41 30H45M17 39H21M29 39H33" />
          </g>
          <circle cx="54" cy="41" r="14" fill="#FFBE36" />
          <path d="M48 41L53 46L61 36" />
        </>}
        {topic === "trend" && <>
          <path d="M8 53H70" />
          <rect x="13" y="36" width="12" height="17" rx="2" fill="white" />
          <rect x="32" y="29" width="12" height="24" rx="2" fill="#FD987E" />
          <rect x="51" y="20" width="12" height="33" rx="2" fill="#82BAED" />
          <path d="M9 28L26 16L36 20L55 5M43 5H56L54 15" strokeWidth="3.5" />
          <path d="M68 12V4M64 8H72" stroke="#D88120" />
        </>}
        {topic === "diff" && <>
          <g transform="rotate(-10 24 28)">
            <rect x="8" y="8" width="33" height="41" rx="5" fill="#96C5F0" />
            <path d="M16 18H31M16 26H25" />
          </g>
          <g transform="rotate(8 46 31)">
            <path d="M30 9H52L63 20V48Q63 53 58 53H30Q25 53 25 48V14Q25 9 30 9Z" fill="white" />
            <path d="M52 9V20H63M33 24H44M33 32H51M33 40H43" />
          </g>
          <path d="M43 51L46 41L65 20Q68 17 72 21Q76 24 73 27L54 48Z" fill="#FFBB2B" />
          <path d="M46 41L54 48M62 24L69 31" />
        </>}
      </svg>
      <span className="roundArrow" aria-hidden="true">↗</span>
    </span>
  );
}

export function Scene({ country }: { country: Country }) {
  return (
    <svg className="scene" aria-hidden="true" viewBox="0 0 260 200" strokeLinejoin="round" strokeLinecap="round">
      <circle cx="154" cy="99" r="64" fill="#FFD063" />
      <path d="M44 69Q31 69 36 59Q39 54 48 55Q55 32 74 49Q90 42 92 57Q112 58 105 69ZM185 40Q173 29 193 28Q201 11 214 26Q232 22 234 33Q250 34 248 40Z" fill="var(--sky)" />
      <path d="M0 200Q49 105 176 145Q236 158 260 112V200Z" fill="#80A7D9" />
      {country === "fr" && <>
        <g stroke="var(--deep)" strokeWidth="4" fill="none">
          <path d="M91 185L122 41L156 185M102 138L150 167M145 138L95 167M112 91L144 135H103L134 91ZM80 91L122 70L165 91ZM91 70L122 41L154 70Z" />
          <path d="M12 78Q49 119 80 91Q174 156 260 79M42 60Q65 87 91 70Q174 117 260 54M154 70Q210 96 260 48" strokeWidth="2" />
        </g>
      </>}
      {country === "nl" && <g stroke="#12304A" strokeWidth="3">
        <path d="M106 180L118 96H156L168 180Z" fill="#FFF9E8" />
        <path d="M116 96Q137 66 158 96Z" fill="#FF977E" />
        <path d="M128 180V152H146V180ZM129 116H145V132H129Z" fill="#729BDB" />
        <g strokeWidth="4" stroke="var(--deep)"><path d="M137 88L78 34M137 88L196 34M137 88L82 146M137 88L192 146" /></g>
        <path d="M78 34L90 26L134 74L126 80ZM196 34L204 46L156 90L148 82ZM192 146L180 154L142 104L150 98ZM82 146L74 134L118 88L126 96Z" fill="#FFCF65" strokeWidth="2.5" />
      </g>}
      {country === "ch" && <g stroke="#12304A" strokeWidth="3">
        <path d="M22 178L104 58L136 104L170 40L246 178Z" fill="#8FA9C8" />
        <path d="M104 58L82 90L98 86L108 98L122 84ZM170 40L142 93L160 86L176 100L190 77Z" fill="white" />
        <path d="M92 180V146L126 122L160 146V180Z" fill="#C98B5B" />
        <path d="M82 152L126 118L170 152" fill="none" stroke="var(--deep)" strokeWidth="6" />
        <path d="M118 180V158H134V180Z" fill="#FFCF65" />
      </g>}
      {country === "au" && <g stroke="#12304A" strokeWidth="3">
        <path d="M62 174Q64 112 118 92Q110 140 122 174Z" fill="#FFF9E8" />
        <path d="M104 174Q108 92 172 66Q158 130 174 174Z" fill="#FFF9E8" />
        <path d="M158 174Q164 118 220 104Q206 142 214 174Z" fill="#FFF9E8" />
        <path d="M46 172H232V188H46Z" fill="#FA886D" />
      </g>}
      {country === "us" && <>
        <g stroke="#12304A" strokeWidth="3">
          <path d="M75 178V115L143 70L206 115V178Z" fill="#FFF9E8" />
          <path d="M172 98V61H191V107Z" fill="#FF977E" />
          <path d="M58 116L142 55L223 116L214 127L142 74L66 127Z" fill="#FA886D" />
          <path d="M129 177V128H154V177Z" fill="#729BDB" />
          <path d="M91 122H111V146H91ZM172 122H192V146H172Z" fill="#FFCF65" />
        </g>
      </>}
      <path d="M0 200Q113 153 260 168V200Z" fill="var(--deep)" />
    </svg>
  );
}

export function Pen() {
  return <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" stroke="#476784" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" fill="none">
    <path d="M4 16L16 4Q18 2 20 4Q22 6 20 8L8 20L3 21ZM14 6L18 10M13 21H21" />
  </svg>;
}

export function Send() {
  return <svg width="21" height="21" aria-hidden="true" viewBox="0 0 24 24" stroke="white" strokeLinecap="round" strokeLinejoin="round" fill="none" strokeWidth="2">
    <path d="M2 10L22 2L14 22L10 14ZM10 14L22 2" />
  </svg>;
}
