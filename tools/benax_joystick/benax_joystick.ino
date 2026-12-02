// // Sol Rush joystick sketch for an Arduino Uno with two thumbstick modules.
// // Only needed if your board's current sketch doesn't print the stick values.
// // Wiring (change the pins below if yours differ):
// //   left stick : VRx -> A0, VRy -> A1, SW -> D2      right stick: VRx -> A2, VRy -> A3, SW -> D3
// //   both       : +5V -> 5V, GND -> GND
// // Prints one line every 10 ms at 115200 baud:  lx,ly,rx,ry,leftClick,rightClick
// // The game works out which number is which during its JOYSTICK SETUP.
// const int AXES[4] = {A0, A1, A2, A3};
// const int CLICKS[2] = {2, 3};

// void setup() {
//   Serial.begin(115200);
//   for (int i = 0; i < 2; i++) pinMode(CLICKS[i], INPUT_PULLUP);
// }

// void loop() {
//   for (int i = 0; i < 4; i++) { Serial.print(analogRead(AXES[i])); Serial.print(','); }
//   Serial.print(digitalRead(CLICKS[0]) == LOW ? 1 : 0); Serial.print(',');
//   Serial.println(digitalRead(CLICKS[1]) == LOW ? 1 : 0);
//   delay(10);
// }


#include <SoftwareSerial.h>

#define CUSTOM_VCC 7

SoftwareSerial BluetoothSerial(10, 9);

const int AXES[4] = {A0, A1, A2, A3};
const int CLICKS[2] = {2, 3};

void setup()
{
  pinMode(CUSTOM_VCC, OUTPUT);
  digitalWrite(CUSTOM_VCC, HIGH);

  BluetoothSerial.begin(9600);

  for (int i = 0; i < 2; i++)
  {
    pinMode(CLICKS[i], INPUT_PULLUP);
  }
}

void loop()
{
  for (int i = 0; i < 4; i++)
  {
    BluetoothSerial.print(analogRead(AXES[i]));
    BluetoothSerial.print(',');
  }

  BluetoothSerial.print(digitalRead(CLICKS[0]) == LOW ? 1 : 0);
  BluetoothSerial.print(',');
  BluetoothSerial.println(digitalRead(CLICKS[1]) == LOW ? 1 : 0);

  delay(10);
}
