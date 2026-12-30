// The moving picture of the start window: the AWIW wordmark as a ribbon that its own dot writes while the PC is prepared.
// Compiled by Windows itself when the window opens (C# 5, inbox WPF only). Without it the window works with a still logo.
// Lengths are those of the traced wordmark, 1200 across; View puts it on the window.
using System;
using System.Collections.Generic;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Windows;
using System.Windows.Input;
using System.Windows.Interop;
using System.Windows.Media;

namespace Awiw.FirstRun {
  public sealed partial class Ribbon : FrameworkElement {
    // The outline of the wordmark (a-w-i, the last w, the eye of the a) and the pen lines through it: x, y, half the width.
    const string Outer = "144.9 80 149.9 79.5 154.9 79.4 159.9 79.4 164.9 79.6 169.9 80 174.9 80.6 179.8 81.5 184.6 82.7 189.4 84.1 194.2 85.7 198.8 87.6 203.3 89.8 207.6 92.3 211.8 95.1 215.7 98.1 219.5 101.4 223.1 104.9 226.5 108.5 229.8 112.3 233 116.2 236.1 120.1 239.1 124 242.1 128.1 245.2 132 248.2 136 251.2 140 254.1 144.1 257.1 148.1 260 152.1 263 156.2 265.9 160.3 268.8 164.3 271.7 168.4 274.7 172.4 277.6 176.5 280.6 180.5 283.5 184.5 286.6 188.5 289.6 192.5 292.7 196.4 295.8 200.4 298.9 204.3 302 208.1 305.3 211.9 308.7 215.6 312.1 219.3 315.5 222.9 319.2 226.3 323 229.6 326.9 232.6 331.1 235.4 335.5 237.8 340.1 239.7 344.9 241 349.9 241.6 354.9 241.5 359.8 240.5 364.5 238.8 368.9 236.5 373.1 233.7 376.8 230.4 380.3 226.8 383.5 223 386.6 219 389.5 215 392.4 210.9 395.2 206.8 398 202.6 400.9 198.5 403.8 194.5 406.8 190.5 409.9 186.5 413.1 182.7 416.5 179 420 175.5 423.8 172.2 427.7 169.1 431.9 166.3 436.2 163.8 440.6 161.5 445.3 159.6 450 158 454.8 156.8 459.8 155.9 464.7 155.4 469.7 155.3 474.7 155.6 479.7 156.4 484.5 157.6 489.3 159 494 160.8 498.4 163 502.7 165.6 506.9 168.4 510.8 171.6 514.4 175 518 178.5 521.3 182.2 524.5 186.1 527.5 190.1 530.4 194.2 533.2 198.3 536 202.4 538.8 206.6 541.5 210.8 544.2 215 547 219.2 549.8 223.3 552.8 227.3 556 231.2 559.5 234.7 563.3 237.9 567.5 240.6 572 242.7 576.9 244.1 581.8 244.4 586.8 243.8 591.6 242.3 596.1 240.2 600.3 237.4 604 234.1 607.3 230.3 610.2 226.2 612.7 222 614.9 217.5 616.9 212.9 618.6 208.2 620.2 203.4 621.5 198.6 622.7 193.7 623.8 188.9 624.8 184 625.7 179 626.5 174.1 627.4 169.2 628.2 164.2 629.1 159.3 630.1 154.4 631.3 149.6 632.6 144.7 634.2 140 636 135.4 638.2 130.9 640.8 126.6 643.7 122.5 647 118.7 650.5 115.2 654.5 112.1 658.6 109.3 662.9 106.8 667.5 104.7 672.1 102.9 676.9 101.5 681.8 100.6 686.8 99.8 691.8 99.3 696.8 99.2 701.8 99.3 706.7 99.8 711.7 100.6 716.5 101.8 721.2 103.5 725.7 105.8 729.6 108.9 732.5 113 734.1 117.7 734.5 122.7 733.9 127.6 732.6 132.4 730.9 137.2 729 141.8 727 146.4 724.9 150.9 722.8 155.5 720.7 160 718.5 164.5 716.3 169 714.1 173.4 711.8 177.9 709.5 182.3 707.2 186.8 704.7 191.1 702.2 195.5 699.7 199.8 697.2 204.1 694.7 208.4 692.1 212.7 689.4 216.9 686.7 221.2 684 225.3 681.2 229.5 678.4 233.6 675.6 237.8 672.7 241.8 669.6 245.8 666.6 249.8 663.5 253.7 660.3 257.6 657.1 261.4 653.8 265.1 650.4 268.8 647 272.5 643.4 276 639.7 279.3 635.9 282.6 632.1 285.8 628.2 288.9 624.2 292 620.1 294.8 615.8 297.4 611.5 299.9 607.1 302.4 602.6 304.6 598.1 306.6 593.4 308.3 588.6 309.9 583.8 311.2 578.9 312.3 574 313.3 569.1 313.9 564.1 314.3 559.1 314.3 554.1 314.2 549.1 313.7 544.1 312.9 539.2 311.9 534.4 310.7 529.6 309.2 525 307.3 520.5 305.2 516.1 302.7 511.9 300.1 507.8 297.2 503.8 294.2 500 290.9 496.4 287.4 493 283.8 489.6 280.1 486.3 276.4 483.1 272.5 480 268.6 477 264.6 474.1 260.5 471.1 256.5 468 252.6 464.7 248.8 461.1 245.4 457 242.5 452.5 240.5 447.6 239.4 442.6 239.6 437.8 241 433.3 243.2 429.3 246.1 425.7 249.6 422.3 253.3 419.2 257.2 416.1 261.1 413 265.1 409.9 269 406.6 272.8 403.3 276.5 399.9 280.2 396.5 283.8 392.9 287.3 389.2 290.7 385.4 293.9 381.4 296.9 377.2 299.7 373 302.4 368.6 304.8 364.1 306.9 359.4 308.7 354.7 310.3 349.9 311.7 345 312.8 340.1 313.7 335.1 314.2 330.1 314.4 325.1 314.4 320.1 314.1 315.1 313.6 310.2 312.7 305.3 311.7 300.5 310.4 295.7 308.8 291.1 307.1 286.5 305 282 302.8 277.7 300.3 273.4 297.7 269.2 294.9 265.2 292 261.3 288.9 257.5 285.6 253.8 282.3 250.1 278.9 246.5 275.4 243 271.9 239.3 268.5 235.3 265.4 231.1 262.8 226.5 260.8 221.6 259.7 216.6 259.6 211.7 260.6 207 262.2 202.6 264.6 198.4 267.3 194.4 270.3 190.4 273.3 186.4 276.3 182.4 279.2 178.3 282.1 174.1 284.9 169.9 287.6 165.7 290.3 161.4 292.9 157 295.3 152.6 297.6 148.1 299.8 143.6 302 139 304 134.4 305.8 129.7 307.5 124.9 309 120.1 310.4 115.3 311.7 110.4 312.7 105.5 313.7 100.5 314.4 95.5 315 90.6 315.4 85.6 315.6 80.6 315.5 75.6 315.3 70.6 314.9 65.6 314.2 60.7 313.3 55.9 312.1 51 310.7 46.3 309.1 41.7 307.2 37.2 305 32.9 302.5 28.7 299.7 24.8 296.6 21.2 293.2 17.8 289.5 14.7 285.6 12 281.4 9.6 277 7.7 272.4 6.2 267.6 5.2 262.7 4.5 257.7 4.3 252.7 4.5 247.8 5.1 242.8 6 237.9 7.4 233.1 9.2 228.4 11.4 223.9 13.8 219.5 16.6 215.4 19.6 211.4 23 207.7 26.5 204.2 30.3 200.9 34.2 197.8 38.3 194.9 42.5 192.2 46.8 189.6 51.2 187.2 55.7 185 60.2 183 64.9 181 69.5 179.2 74.2 177.6 79 176.1 83.8 174.7 88.7 173.5 93.5 172.4 98.4 171.4 103.4 170.6 108.3 169.9 113.3 169.2 118.2 168.6 123.2 168 128.2 167.7 133.2 167.5 138.2 167.4 143.2 167.4 148.2 167.4 153.2 167.3 158.2 166.6 162.8 164.7 166.6 161.5 169 157.2 169.8 152.3 168.9 147.4 166.9 142.8 163.9 138.8 160.3 135.3 156.2 132.5 151.7 130.3 147 128.8 142.1 127.8 137.1 127.5 132.1 127.7 127.1 128.2 122.2 129.1 117.3 130.3 112.6 131.9 107.9 133.7 103.4 135.8 98.9 138.1 94.6 140.5 90.3 143.1 86.1 145.8 81.9 148.5 77.6 151.2 73.3 153.7 68.7 155.7 64 157.4 59.2 158.5 54.2 158.6 49.2 157.8 44.8 155.5 41.6 151.7 40.4 146.9 41.1 142 43.1 137.4 45.8 133.2 49 129.3 52.4 125.7 56 122.2 59.7 118.9 63.6 115.7 67.5 112.6 71.5 109.6 75.6 106.8 79.8 104 84 101.4 88.4 98.8 92.8 96.5 97.2 94.2 101.8 92.1 106.3 90.1 111 88.3 115.7 86.6 120.5 85.1 125.3 83.8 130.2 82.6 135 81.5 140 80.6";
    const string Last = "1132.9 84 1137.9 83.5 1142.9 83.4 1147.9 83.5 1152.9 84.2 1157.7 85.2 1162.5 86.8 1167.1 88.7 1171.5 91.1 1175.6 94 1179.3 97.3 1182.7 101 1185.6 105 1188 109.4 1190.1 113.9 1191.7 118.7 1192.9 123.5 1193.8 128.4 1194.4 133.4 1194.6 138.4 1194.7 143.4 1194.6 148.4 1194.5 153.4 1194.1 158.4 1193.5 163.3 1192.9 168.3 1192 173.2 1191.1 178.1 1190 183 1188.8 187.8 1187.5 192.6 1186.1 197.4 1184.5 202.2 1182.8 206.9 1181 211.5 1179 216.1 1176.9 220.7 1174.7 225.2 1172.4 229.6 1169.9 233.9 1167.2 238.1 1164.5 242.3 1161.7 246.4 1158.7 250.5 1155.6 254.4 1152.4 258.2 1149.1 262 1145.7 265.7 1142.2 269.2 1138.7 272.7 1135 276.1 1131.2 279.3 1127.3 282.5 1123.3 285.5 1119.3 288.5 1115.2 291.3 1110.9 294 1106.6 296.5 1102.2 298.9 1097.8 301.2 1093.3 303.4 1088.8 305.4 1084.1 307.3 1079.4 308.9 1074.7 310.5 1069.9 311.9 1065 313.2 1060.2 314.4 1055.3 315.3 1050.3 316.1 1045.4 316.8 1040.4 317.2 1035.4 317.5 1030.4 317.5 1025.4 317.4 1020.4 317 1015.5 316.5 1010.5 315.7 1005.6 314.7 1000.8 313.5 996 312 991.3 310.3 986.8 308.3 982.3 306 978 303.5 973.8 300.7 969.8 297.8 965.9 294.7 962.2 291.3 958.7 287.7 955.3 284 952.1 280.2 948.9 276.3 945.9 272.4 942.9 268.4 940 264.3 937.1 260.3 934 256.4 930.6 252.6 927 249.2 922.9 246.4 918.3 244.5 913.4 243.4 908.4 243.5 903.6 244.8 899.1 247 895.1 249.9 891.4 253.3 887.9 256.9 884.6 260.7 881.4 264.5 878.2 268.3 875 272.1 871.7 275.9 868.3 279.5 864.8 283.1 861.2 286.6 857.6 290 853.8 293.3 849.9 296.4 845.8 299.3 841.6 302.1 837.3 304.6 832.8 306.7 828.2 308.6 823.5 310.3 818.7 311.7 813.8 312.9 808.9 313.8 804 314.3 799 314.6 794 314.7 789 314.5 784 314.1 779.1 313.3 774.2 312.2 769.4 310.8 764.7 309.2 760.1 307.2 755.6 305 751.3 302.5 747.2 299.6 743.2 296.6 739.4 293.4 735.8 289.9 732.4 286.2 729.2 282.4 726.2 278.4 723.4 274.3 720.7 270.1 718.1 265.8 715.7 261.4 713.5 256.9 711.4 252.4 709.4 247.8 707.6 243.1 705.9 238.4 704.3 233.7 703 228.9 702.9 223.9 704.6 219.2 706.9 214.8 709.2 210.4 711.6 206 714 201.6 716.3 197.2 718.7 192.8 721 188.4 723.3 183.9 725.6 179.5 727.8 175 730.1 170.5 732.2 166 734.4 161.5 736.5 157 738.5 152.4 740.5 147.8 742.6 143.3 745 138.9 749.3 136.8 753.4 139.4 756.2 143.5 758.4 148 760.5 152.5 762.5 157.1 764.6 161.7 766.6 166.2 768.5 170.8 770.4 175.5 772.3 180.1 774.2 184.7 776.2 189.3 778.2 193.9 780.2 198.4 782.2 203 784.4 207.5 786.5 212 788.8 216.5 791.2 220.9 793.8 225.2 796.6 229.3 799.7 233.2 803 236.9 806.9 240.1 811.1 242.7 815.7 244.6 820.7 245.4 825.6 245.2 830.5 243.9 835 241.8 839.1 238.9 842.8 235.6 846.2 232 849.3 228 852.2 223.9 854.9 219.8 857.6 215.5 860.1 211.2 862.6 206.9 865.2 202.6 867.8 198.3 870.4 194.1 873.1 189.9 876 185.8 879.1 181.9 882.3 178.1 885.8 174.5 889.5 171.1 893.4 167.9 897.5 165.1 901.8 162.6 906.3 160.4 910.9 158.6 915.7 157 920.5 155.9 925.5 155.2 930.5 154.9 935.5 155 940.4 155.5 945.3 156.5 950.2 157.8 954.9 159.4 959.5 161.3 964 163.6 968.2 166.2 972.2 169.1 976.1 172.3 979.8 175.7 983.3 179.2 986.7 182.9 989.9 186.7 993 190.7 996 194.7 998.9 198.7 1001.8 202.8 1004.7 206.8 1007.6 210.9 1010.4 215.1 1013.2 219.2 1016.1 223.3 1019.1 227.3 1022.1 231.2 1025.4 235.1 1028.7 238.7 1032.3 242.2 1036.2 245.4 1040.3 248.2 1044.8 250.4 1049.5 252 1054.4 253 1059.4 253.1 1064.3 252.3 1069.1 250.7 1073.5 248.4 1077.6 245.5 1081.2 242.1 1084.3 238.1 1087 233.9 1089.2 229.5 1090.8 224.8 1092 219.9 1092.8 215 1093.2 210 1093.3 205 1093.1 200 1092.7 195 1092.1 190.1 1091.3 185.1 1090.5 180.2 1089.7 175.3 1088.8 170.3 1087.9 165.4 1087.2 160.5 1086.6 155.5 1086.3 150.5 1086.2 145.5 1086.3 140.5 1086.7 135.5 1087.4 130.6 1088.5 125.7 1089.9 120.9 1091.5 116.2 1093.7 111.7 1096.2 107.4 1099.1 103.3 1102.3 99.5 1105.9 96.1 1109.9 93 1114.1 90.3 1118.6 88.1 1123.2 86.3 1128 84.9";
    const string Eye = "147 198 142.1 198.4 137.1 199.1 132.3 200 127.5 201.3 122.8 202.9 118.2 204.8 113.9 207.2 109.8 210 106 213.1 102.6 216.7 99.7 220.8 97.5 225.2 96 229.9 95.4 234.8 95.9 239.8 97.4 244.5 100.1 248.6 103.5 252.2 107.6 255 112 257.2 116.8 258.6 121.7 259.4 126.6 259.6 131.6 259.1 136.4 258.3 141.3 257.2 146 255.6 150.6 253.8 155 251.7 159.4 249.3 163.6 246.7 167.7 243.9 171.6 240.9 175.4 237.6 178.9 234.2 182.2 230.4 184.9 226.2 186.8 221.7 187.7 216.8 187 212 184.5 207.7 180.7 204.6 176.2 202.5 171.5 200.9 166.7 199.7 161.8 198.8 156.9 198.2 152 197.9";
    const string Bowl = "171.9 182 18.5 165 182.2 16.9 157.3 182.6 15.6 148.9 182.9 15.2 140.3 183.3 15.2 132.3 183.9 16 124.7 185 16.6 116.8 186.8 17.2 108.7 189.1 18.3 100.8 191.9 20.1 93.8 195 21.9 87.5 198.5 23.6 81.5 202.7 25.4 75.3 207.7 27.7 69.6 213.2 30.4 64.8 218.6 33.2 61.1 223.3 35.5 58.1 228 37.9 55.4 233.2 40 53.1 238.6 42.5 51.6 243.7 44.5 50.9 247.5 45.6 50.9 250.4 46.2 51.6 253.9 46.4 53.4 258.4 46.1 56.4 263 45 59.7 266.8 43.8 62.2 269.3 42.8 64.3 271 41.9 67.4 272.9 40.8 72 275.5 38.9 77.8 278.3 36.6 84.2 280.6 34.4 90.9 282.5 32.1 98.2 283.7 29.9 106.5 284.3 27.6 115.3 284.1 25.5 124.1 283.1 23.7 132.4 281.4 22.3 140.6 278.8 21 149.4 275.3 19.8 158.5 270.9 18.8 167.3 265.8 18.3 175.2 260.8 18.2 182.3 255.8 18.4 189.2 250.6 19 196.3 245.2 20.1 203 240 22.4 208.7 235.6 25.1 213.1 232.4 27.4 215 231 28.6";
    const string Main = "52 147 11.1 58.4 142.6 15.7 65.3 137.8 17.7 72.7 132.5 18.4 80 127.3 18.9 86.7 122.7 19.4 93.4 118.7 19.7 100.7 115 20 108.8 111.7 20.5 117.3 108.8 20.9 125.4 106.6 21.6 133.5 105.3 22.4 141.9 104.7 23.1 150.9 104.7 24.4 159.7 105.7 25.9 167.2 107.9 26.9 173.3 110 28.3 178.8 112.6 29.3 184.7 116 30.9 191.3 120.9 32.7 197.5 128.1 33.9 202.8 136.7 35.6 207.7 146.5 38.3 211.5 158.1 42.1 216.2 171 46.4 224.2 183.4 46.5 231.5 195.9 47.3 238 207.9 50.6 247.7 217.2 48.4 258.4 226.8 45 269.4 237.4 43.3 280.3 247.8 42.7 290.3 257 42.2 299.9 264.2 41.6 309.8 269.5 40.2 319.7 274.4 39.4 329.9 276.7 37.7 339.5 276.5 35.9 347.9 276.2 34.5 355.7 274 32.6 363.9 270.7 30.5 372.5 266.3 28.6 380.8 260.4 26.7 388.2 254 25.3 394.6 247.1 24.4 401.2 239.6 24.3 408.5 231.6 24.9 416.3 223.6 26 423.8 216.7 28.1 430.7 211.3 30.6 437.1 207.2 32.9 443.5 204 35.7 449.9 201.1 38.3 456.4 199.4 40.9 462.8 199.6 42.2 469.2 200.3 43.5 476.5 202.9 44.1 484.5 208.1 44 492 215.8 42.8 498.9 224.1 42.1 505.1 232 41.9 510.7 239.6 41.6 516.6 247.3 41 523.1 255.1 40.6 530.2 262.3 40.3 537.7 268 39.6 545.1 272.5 39 553 275.8 38.1 561.7 277.5 36.3 570.9 277.7 34.1 579.8 277 32.7 588.2 275.3 31.5 597.1 272.5 30.5 607 268.2 29.3 616.7 260.6 28.4 625.8 251.7 28 633.8 242.4 28.6 640.6 232.8 29.9 646.7 222.4 31.3 652.5 210.7 33.1 657.9 198.3 35.4 662.8 186.4 37.8 667 175.6 40.1 671 165.5 42 675.4 155.2 42.8 681.5 145.7 41.6 689.2 138.4 37.7 696.2 133.1 33.5 701.9 129 29.6";
    const string End = "748.9 151.7 9.3 749.3 163.6 14.4 749.3 176.4 20 749.1 189.5 25.1 748.6 201.4 30.2 748 211.3 34.7 747.7 220 38.4 747.9 228.9 42.1 752.2 237.7 42.3 757.1 246.4 42.4 762.4 254.1 42.3 768 260.8 42 774.2 267 41.7 782 271.9 40.4 790.9 275.3 38.4 799.7 277.4 36.5 808.3 277.8 34 817.1 277.3 32.1 826.9 275.2 30 837.2 270.7 27.7 846.8 264.4 25.5 854.8 257 24 861.9 249.8 23.7 868.6 242.2 24 875.7 234.2 24.8 882.9 226.4 26.2 889.9 219.6 28.7 896.1 214.3 31.4 901.8 210.2 34 907.6 206.8 36.7 913.6 204 39.4 919.5 201.8 42 925.6 201.1 44 931.9 201.2 45.4 939 203.4 46 946.8 208.2 45 954.7 214.7 44.3 961.4 222.4 43.2 967.5 229.9 42.7 973.2 237.3 42.8 979.3 245.1 42.7 985.8 253.2 42.1 992.2 261.3 42.3 999.5 267.2 40.8 1006.4 272.2 39.6 1013.8 276.2 38.1 1022 279.6 36.3 1030.9 281.8 34.4 1039.8 283.6 33 1048.8 283.8 31.3 1058.6 283.2 30.2 1069.6 280.7 28.9 1081.5 275.9 28.1 1093 269.6 28.6 1103.2 262.3 29.8 1111.3 253.7 31.1 1118.8 244.4 33.1 1125.3 233.4 35.5 1130.9 221.6 38.6 1134.8 209.6 41.6 1137.5 197.9 44.4 1139 185.9 47.1 1139.8 172.5 49.9 1140.4 158.4 53 1140.6 145.1 54.1 1142.9 135 51.4 1148.3 128.4 43.9";
    const double DotX = 697, DotY = 45, DotSize = 37, Extent = 1320, Edge = 60;
    enum Way { Ride, Hop, Down, Perch, Out, Home }
    sealed class Pen { public double[] X, Y, R, At; public double Length; }

    readonly Point[][] outline = { Points(Outer), Points(Last), Points(Eye) };
    readonly Pen[] pens = { Line(Bowl), Line(Main), Line(End) };
    readonly double total;
    readonly double[] height = new double[90], speed = new double[90];
    readonly DrawingVisual visual = new DrawingVisual();
    readonly SolidColorBrush ghost = new SolidColorBrush(), dotBrush = new SolidColorBrush(Orange);
    static readonly Color Orange = Color.FromRgb(255, 157, 92), Ink = Color.FromRgb(11, 11, 13);
    static readonly Brush Ground = Frozen(new SolidColorBrush(Ink)), Fill = Frozen(new SolidColorBrush(Orange));

    Way way = Way.Hop;
    double goal, head, clock, down, flash, flood, calm = 1;
    int drawn;
    double dotX = 40, dotY = -400, fall, turn = -2, squash, course;
    double scale = .52, left = 68, top = 92, toScale = .52, toLeft = 68, toTop = 92;
    double hopX, hopY, hopHeight, hopTime, hopLength = 1; Func<Point> hopTo; Action hopEnd;
    bool landing; Point? pointer; TimeSpan last = TimeSpan.MinValue; double drawnAt, livelyTo;

    public event EventHandler Flooded;
    public int Frames { get; private set; }

    public Ribbon() {
      foreach (Pen pen in pens) total += pen.Length;
      AddVisualChild(visual);
      Loaded += delegate { CompositionTarget.Rendering += Tick; Enter(); };
      Unloaded += delegate { CompositionTarget.Rendering -= Tick; };
    }
    protected override int VisualChildrenCount { get { return 1; } }
    protected override Visual GetVisualChild(int index) { return visual; }
    protected override HitTestResult HitTestCore(PointHitTestParameters p) { return new PointHitTestResult(this, p.HitPoint); }

    // How much of the preparation is done, 0 to 1. The ribbon is written up to there, never past it.
    public void Go(double share) { goal = total * Math.Max(0, Math.Min(1, share)); }
    // Everything is ready: write what is left and jump onto the i.
    public void Land() { goal = total; landing = true; }
    // Stopped: the dot loses its footing and comes to rest beside the reason.
    public void Fall() { landing = false; Calm(); way = Way.Down; hopTo = null; fall = -520; toScale = .24; toLeft = 44; toTop = 26; for (int i = 0; i < speed.Length; i++) speed[i] += 120; }
    // Taken up again: back to where the pen stood.
    public void Rise() {
      if (way != Way.Down) return;
      toScale = .52; toLeft = 68; toTop = 92;
      Hop(delegate { return OnRibbon(head); }, 260, 760, delegate { way = Way.Ride; Push(OnRibbon(head).X, 420, 5); });
    }
    public void Flood() { if (flood == 0) flood = .001; }
    // A dark frame, whatever the colours of this Windows.
    public static void Darken(Window window) {
      try { int on = 1; DwmSetWindowAttribute(new WindowInteropHelper(window).Handle, 20, ref on, sizeof(int)); } catch (Exception) { }
    }
    [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr window, int attribute, ref int value, int size);

    void Enter() { Hop(delegate { return OnRibbon(head); }, 0, 620, delegate { way = Way.Ride; Push(OnRibbon(head).X, 420, 5); }); }
    void Hop(Func<Point> to, double high, double ms, Action end) { hopX = dotX; hopY = dotY; hopTo = to; hopHeight = high; hopLength = ms / 1000; hopTime = 0; hopEnd = end; way = Way.Hop; }

    protected override void OnMouseMove(MouseEventArgs e) {
      Point p = e.GetPosition(this); p = new Point((p.X - left) / scale, (p.Y - top) / scale);
      if (pointer.HasValue && p.Y > -40 && p.Y < 360) {
        double v = (p.Y - pointer.Value.Y) * 3.2 + Math.Abs(p.X - pointer.Value.X) * .7 * (p.Y < 170 ? 1 : -1);
        Push(p.X, Math.Max(-120, Math.Min(120, v)), 4);
      }
      pointer = p;
    }
    protected override void OnMouseLeave(MouseEventArgs e) { pointer = null; }
    protected override void OnMouseLeftButtonDown(MouseButtonEventArgs e) {
      Point p = e.GetPosition(this); p = new Point((p.X - left) / scale, (p.Y - top) / scale);
      if (Tickle(p.X, p.Y) || Poke(p.X, p.Y)) return;
      Push(p.X, 520, 5);
      Window window = Window.GetWindow(this);
      if (window != null) window.DragMove();
    }

    void Push(double x, double v, double wide) {
      double c = (x + Edge) / Extent * speed.Length; if (Math.Abs(v) > 30) livelyTo = clock + 1.6;
      for (int i = 0; i < speed.Length; i++) { double d = (i - c) / wide; speed[i] += v * Math.Exp(-d * d); }
    }
    double Sag(double x) {
      double f = Math.Max(0, Math.Min(height.Length - 1.001, (x + Edge) / Extent * height.Length)); int i = (int)f; double u = f - i;
      return height[i] * (1 - u) + height[i + 1] * u;
    }
    // Where the pen stands after d of the way: which line, and the point with its width.
    int At(double d, out double x, out double y, out double r) {
      d = Math.Max(0, Math.Min(total, d));
      for (int k = 0; ; k++) {
        Pen pen = pens[k];
        if (d <= pen.Length || k == pens.Length - 1) {
          int i = 1; while (i < pen.At.Length - 1 && pen.At[i] < d) i++;
          double u = Math.Min(1, (d - pen.At[i - 1]) / Math.Max(.001, pen.At[i] - pen.At[i - 1]));
          x = pen.X[i - 1] + (pen.X[i] - pen.X[i - 1]) * u; y = pen.Y[i - 1] + (pen.Y[i] - pen.Y[i - 1]) * u; r = pen.R[i - 1] + (pen.R[i] - pen.R[i - 1]) * u;
          return k;
        }
        d -= pen.Length;
      }
    }
    Point OnRibbon(double d) { double x, y, r; At(d, out x, out y, out r); return new Point(x, y + Sag(x)); }

    void Tick(object sender, EventArgs e) {
      TimeSpan now = ((RenderingEventArgs)e).RenderingTime;
      if (now == last) return;
      double dt = last == TimeSpan.MinValue ? 0 : Math.Min(.05, (now - last).TotalSeconds); last = now; Frames++;
      while (dt > 0) { Step(Math.Min(dt, 1 / 90.0)); dt -= 1 / 90.0; }
      // While the work only waits, sixty pictures a second are plenty and leave this PC to the installation.
      bool lively = way == Way.Hop || way == Way.Out || way == Way.Home || life.Count > 0 || (way == Way.Ride && Math.Abs(goal - head) > 1) || flood > 0 || clock < livelyTo;
      if (lively || clock - drawnAt > .0155) { Draw(); drawnAt = clock; }
      if (flood >= 1) { flood = 2; if (Flooded != null) Flooded(this, EventArgs.Empty); }
    }

    void Step(double dt) {
      int n = height.Length; clock += dt;
      for (int half = 0; half < 2; half++) {
        for (int i = 0; i < n; i++) speed[i] += ((height[Math.Max(0, i - 1)] + height[Math.Min(n - 1, i + 1)] - 2 * height[i]) * 900 - height[i] * 26 - speed[i] * 2.6) * dt / 2;
        for (int i = 0; i < n; i++) height[i] += speed[i] * dt / 2;
      }
      if (way != Way.Down) for (int i = 0; i < n; i++) speed[i] += Math.Sin(i * .17 - clock * 2.1) * calm * 95 * dt;
      double follow = 1 - Math.Exp(-dt * 5);
      scale += (toScale - scale) * follow; left += (toLeft - left) * follow; top += (toTop - top) * follow;
      flash *= Math.Exp(-dt * 2.2); down += ((way == Way.Down ? 1 : 0) - down) * (1 - Math.Exp(-dt * 4));
      if (flood > 0 && flood < 1) flood = Math.Min(1, flood + dt / .62);
      if (way == Way.Ride) Ride(dt); else if (way == Way.Hop) Fly(dt); else if (way == Way.Down) Tumble(dt); else if (way == Way.Perch) Perch(dt);
      Accompany(dt);
    }
    void Ride(double dt) {
      double gap = goal - head, far = Math.Abs(gap), v = Math.Min(landing ? 2600 : 1500, far * 3.2 + (far > 1 ? 40 : 0)), next = head + Math.Sign(gap) * Math.Min(far, v * dt), x, y, r;
      if (landing && far < 1) {
        landing = false;
        Hop(delegate { return new Point(DotX, DotY + Sag(DotX)); }, 190, 820, delegate { way = Way.Perch; flash = 1; calm = .45; Push(DotX, 900, 6); });
        return;
      }
      int line = At(next + .02, out x, out y, out r);
      if (gap > 0 && line > drawn) {
        drawn = line; head = 0; for (int k = 0; k < line; k++) head += pens[k].Length;
        double sx = pens[line].X[0], sy = pens[line].Y[0];
        Hop(delegate { return new Point(sx, sy + Sag(sx)); }, 90, 430, delegate { way = Way.Ride; Push(sx, 160, 4); });
        return;
      }
      if (gap < 0) drawn = line;
      double ox, oy; At(head, out ox, out oy, out r); head = next; At(next, out x, out y, out r);
      double rock = far < 1.5 ? Math.Sin(clock * 2.6) * calm : 0, e = 1 - Math.Exp(-dt * 26);
      turn += Math.Sqrt((x - ox) * (x - ox) + (y - oy) * (y - oy)) * (x >= ox ? 1 : -1) / 34;
      dotX += (x + rock * 5 - dotX) * e; dotY += (y + Sag(x) - Math.Abs(rock) * 3 - dotY) * e;
      squash += (Math.Min(.22, v * (far > 2 ? 1 : 0) / 5200) - squash) * .2;
      if (x != ox || y != oy) course = Math.Atan2(y - oy, x - ox);
      if (far > 2) Push(dotX, Math.Sin(clock * 30) * 7, 3);
    }
    void Fly(double dt) {
      if (hopTo == null) return;
      hopTime += dt; double u = Math.Min(1, hopTime / hopLength), e = u < .5 ? 2 * u * u : 1 - 2 * (1 - u) * (1 - u), m = .35 * u + .65 * e, ox = dotX, oy = dotY; Point to = hopTo();
      dotX = hopX + (to.X - hopX) * m; dotY = hopY + (to.Y - hopY) * u - 4 * hopHeight * u * (1 - u);
      turn += dt * 9 * (1 - u * .6); course = Math.Atan2(dotY - oy, dotX - ox); squash = .16 * Math.Sin(u * Math.PI);
      if (u >= 1) { squash = -.28; hopTo = null; hopEnd(); }
    }
    void Tumble(double dt) {
      double floorX = (58 - left) / scale, floorY = (137 - top) / scale;
      fall += 2600 * dt; dotX += (floorX - dotX) * (1 - Math.Exp(-dt * 3.4)); dotY += fall * dt;
      turn -= (1 - Math.Exp(-dt * 3)) * Math.Max(-1, Math.Min(1, (dotX - floorX) / 160));
      if (dotY > floorY) { dotY = floorY; if (fall > 240) squash = -.3 * Math.Min(1, fall / 1200); fall *= -.42; if (Math.Abs(fall) < 90) fall = 0; }
      squash *= Math.Exp(-dt * 9); course = Math.PI / 2;
    }
    void Perch(double dt) {
      // With legs it stands on the i; without, it floats over it.
      double seat = DotY + Sag(DotX) - Math.Abs(Math.Sin(clock * 1.5)) * 4 * (1 - Math.Min(1, face)); if (limb > 0) seat = Mix(seat, Under(DotX) - DotSize - Leg * (1 - sit * .82), Math.Min(1, limb));
      dotX = DotX + Math.Sin(clock * 62) * 3.4 * Math.Min(1, tremor); dotY += (seat - leap - dotY) * (1 - Math.Exp(-dt * (leap > 0 ? 60 : 20)));
      turn += (Math.Round(turn / (Math.PI / 2)) * Math.PI / 2 - turn) * (1 - Math.Exp(-dt * 10)); squash *= Math.Exp(-dt * 7); course = Math.PI / 2;
    }

    void Draw() {
      double w = ActualWidth, h = ActualHeight, x = left + dotX * scale, y = top + dotY * scale;
      using (DrawingContext g = visual.RenderOpen()) {
        Rect all = new Rect(0, 0, w, h); g.PushClip(new RectangleGeometry(all));
        g.DrawRectangle(Ground, null, all);
        g.DrawRectangle(Light(new Point(x, y), 330 + flash * 260, Glow(Mix(.2, .1, down) + flash * .28, 150, 86), Glow(Mix(.07, .04, down) + flash * .1, 130, 70), Glow(0, 120, 60), .35), null, all);
        g.PushTransform(new MatrixTransform(scale, 0, 0, scale, left, top));
        ghost.Color = Color.FromArgb((byte)(255 * .05 * (1 - down * .5)), 241, 238, 232);
        Geometry first = Shape(0, 2), second = Shape(1, -1);
        g.DrawGeometry(ghost, null, first); g.DrawGeometry(ghost, null, second);
        double lit = 1 - down * .62;
        Brush white = Light(new Point(dotX, dotY), 330, Lit(255, 186, 138, lit), Lit(253, 224, 202, lit), Lit(248, 247, 243, lit), .3);
        Written(g, white, first, 0, 1); Written(g, white, second, 2, 2);
        DrawTrail(g);
        g.Pop();
        Transform self = new MatrixTransform(scale, 0, 0, scale, 0, 0), tilt = new RotateTransform(lean * 180 / Math.PI);
        double size = DotSize * scale * (1 - .45 * light) * (1 + (way == Way.Down ? -.3 * Math.Min(1, down) : 0));
        g.PushTransform(new TranslateTransform(x, y));
        g.DrawEllipse(Light(new Point(0, 0), size * 2.6, Glow(.5 * (1 - down * .5), 150, 86), Glow(.2 * (1 - down * .5), 140, 76), Glow(0, 140, 70), .55), null, new Point(0, 0), size * 2.6, size * 2.6);
        dotBrush.Color = Color.FromRgb(255, (byte)Mix(Mix(Mix(157, 138, down), 226, light), 86, anger * .9), (byte)Mix(Mix(Mix(92, 102, down), 196, light), 58, anger * .9));
        g.PushTransform(tilt); g.PushTransform(self); DrawSteam(g); DrawLimbs(g); g.Pop();
        Matrix m = Matrix.Identity; m.Rotate((turn - course) * 180 / Math.PI); m.Scale(1 + squash, 1 - squash * .8); m.Rotate(course * 180 / Math.PI); m.Translate(0, Seat * scale);
        g.PushTransform(new MatrixTransform(m));
        g.DrawRoundedRectangle(dotBrush, null, new Rect(-size, -size, 2 * size, 2 * size), size * Mix(.52, 1, light), size * Mix(.52, 1, light));
        g.Pop(); g.PushTransform(self); DrawFace(g); g.Pop(); g.Pop(); g.Pop();
        DrawWords(g, x, y - (DotSize + 8) * scale);
        if (flood > 0) { double u = Math.Min(1, flood), r = Mix(12, 1000, u * u * (3 - 2 * u)); g.DrawEllipse(Fill, null, new Point(x, y), r, r); }
        g.Pop();
      }
    }
    // The outline where the string has carried it.
    Geometry Shape(int a, int b) {
      StreamGeometry shape = new StreamGeometry { FillRule = FillRule.EvenOdd };
      using (StreamGeometryContext g = shape.Open()) for (int k = a; k >= 0; k = k == a ? b : -1) {
        Point[] p = outline[k]; Point[] curve = new Point[p.Length * 2]; Point here = new Point(p[0].X, p[0].Y + Sag(p[0].X)), start = here;
        for (int i = 0; i < p.Length; i++) { Point next = i + 1 < p.Length ? new Point(p[i + 1].X, p[i + 1].Y + Sag(p[i + 1].X)) : start; curve[2 * i] = here; curve[2 * i + 1] = new Point((here.X + next.X) / 2, (here.Y + next.Y) / 2); here = next; }
        g.BeginFigure(curve[curve.Length - 1], true, true); g.PolyQuadraticBezierTo(curve, false, false);
      }
      shape.Freeze(); return shape;
    }
    // The part of it that is written: the outline inside the track of the pen, whose round tip is as wide as the ribbon there.
    void Written(DrawingContext g, Brush brush, Geometry shape, int from, int to) {
      double before = 0; for (int k = 0; k < from; k++) before += pens[k].Length;
      if (head - before <= .1) return;
      StreamGeometry track = new StreamGeometry { FillRule = FillRule.Nonzero };
      using (StreamGeometryContext c = track.Open()) for (int k = from; k <= to; k++) {
        Pen pen = pens[k]; double end = Math.Min(head - before, pen.Length); before += pen.Length; if (end <= .1) break;
        bool whole = end >= pen.Length; Point was = new Point(); double wasR = -1;
        for (int i = 0; i < pen.At.Length; i++) {
          bool tip = pen.At[i] >= end; double s = tip ? end : pen.At[i], u = tip && i > 0 ? (end - pen.At[i - 1]) / Math.Max(.001, pen.At[i] - pen.At[i - 1]) : 1; int o = Math.Max(0, i - 1);
          Point at = new Point(Mix(pen.X[o], pen.X[i], u), 0); at.Y = Mix(pen.Y[o], pen.Y[i], u) + Sag(at.X);
          double r = Mix(pen.R[o], pen.R[i], u) + 1 + Math.Min(9, (end - s) * .12) + (whole && k > 0 ? 9 : 0);
          c.BeginFigure(new Point(at.X - r, at.Y), true, true); c.ArcTo(new Point(at.X + r, at.Y), new Size(r, r), 0, false, SweepDirection.Clockwise, false, false); c.ArcTo(new Point(at.X - r, at.Y), new Size(r, r), 0, false, SweepDirection.Clockwise, false, false);
          if (wasR > 0) {
            Vector along = at - was; if (along.Length > .01) { along.Normalize(); Vector side = new Vector(-along.Y, along.X);
              c.BeginFigure(was - side * wasR, true, true); c.PolyLineTo(new[] { at - side * r, at + side * r, was + side * wasR }, false, false); }
          }
          was = at; wasR = r; if (tip) break;
        }
      }
      track.Freeze();
      g.PushClip(track); g.DrawGeometry(brush, null, shape); g.Pop();
    }

    static Brush Light(Point at, double radius, Color a, Color b, Color c, double middle) {
      RadialGradientBrush brush = new RadialGradientBrush { MappingMode = BrushMappingMode.Absolute, Center = at, GradientOrigin = at, RadiusX = radius, RadiusY = radius };
      brush.GradientStops.Add(new GradientStop(a, 0)); brush.GradientStops.Add(new GradientStop(b, middle)); brush.GradientStops.Add(new GradientStop(c, 1)); brush.Freeze(); return brush;
    }
    static Color Glow(double a, byte g, byte b) { return Color.FromArgb((byte)(255 * Math.Max(0, Math.Min(1, a))), 255, g, b); }
    static Color Lit(double r, double g, double b, double lit) { return Color.FromRgb((byte)Mix(Ink.R, r, lit), (byte)Mix(Ink.G, g, lit), (byte)Mix(Ink.B, b, lit)); }
    static double Mix(double a, double b, double u) { return a + (b - a) * u; }
    static Brush Frozen(Brush brush) { brush.Freeze(); return brush; }
    static double[] Numbers(string text) { string[] s = text.Split(' '); double[] v = new double[s.Length]; for (int i = 0; i < s.Length; i++) v[i] = double.Parse(s[i], CultureInfo.InvariantCulture); return v; }
    static Point[] Points(string text) { double[] v = Numbers(text); Point[] p = new Point[v.Length / 2]; for (int i = 0; i < p.Length; i++) p[i] = new Point(v[2 * i], v[2 * i + 1]); return p; }
    static Pen Line(string text) {
      double[] v = Numbers(text); int n = v.Length / 3; Pen pen = new Pen { X = new double[n], Y = new double[n], R = new double[n], At = new double[n] };
      for (int i = 0; i < n; i++) { pen.X[i] = v[3 * i]; pen.Y[i] = v[3 * i + 1]; pen.R[i] = v[3 * i + 2]; if (i > 0) pen.At[i] = pen.Length += Math.Sqrt(Math.Pow(pen.X[i] - pen.X[i - 1], 2) + Math.Pow(pen.Y[i] - pen.Y[i - 1], 2)); }
      return pen;
    }
  }
}
