<img width="1452" height="1164" alt="sc_jmremote" src="https://github.com/user-attachments/assets/8cc5d5e1-6f02-4a9a-b588-32bc28ab8e8e" />

# JmRemote

Control my audio plugins from a phone or tablet on the same Wi-Fi. There is no app to install on the phone: it opens a page in its browser.

The plugins connect to **JmRemote Hub**, a small app on the computer that runs your DAW, and the phone connects to the hub.

## What you can do

- See the plugins that are open in your DAW, with their track names.
- Move their controls from the phone. The plugin, the DAW and the phone always show the same values.
- Watch the meters from anywhere in the room.

| Product | Version |
| --- | --- |
| [ZeroEQ](https://github.com/Jun-Murakami/ZeroEQ), [ZeroComp](https://github.com/Jun-Murakami/ZeroComp), [ZeroLimit](https://github.com/Jun-Murakami/ZeroLimit), [ZeroGate](https://github.com/Jun-Murakami/ZeroGate), [ZeroStrip](https://github.com/Jun-Murakami/ZeroStrip), [TinyVU](https://github.com/Jun-Murakami/TinyVU), [TestTone](https://github.com/Jun-Murakami/TestTone) | 1.5.0 or later |
| [MixCompare](https://github.com/Jun-Murakami/MixCompare) | 3.5.0 or later |
| Synth-80, Synth-80 FX, Synth81Z | 1.5.0 or later |

## What you need

- **JmRemote Hub** for macOS, Windows or Linux, on the same computer as your DAW.
- A phone or tablet on the same Wi-Fi as that computer.
- One or more of the plugins above.

## Set up JmRemote Hub

1. Download the installer for your computer from the [JmRemote Hub page](https://jun-murakami.web.app/apps/remotehub) and install it. (The installer includes the latest versions of all free plugins distributed on this site, and you can select and install whichever ones you like.)
2. Start **JmRemote Hub**.
3. Allow network access when your computer asks:
   - **macOS**: allow local network access (or incoming connections). Without it, the phone cannot connect.
   - **Windows**: allow **private networks** only. If your Wi-Fi is set to *Public* in Windows, the phone may not connect.

Closing the window does not quit the hub. It keeps running in the menu bar (macOS) or the system tray (Windows and Linux). On Linux desktops without a system tray, the window is minimized instead. To quit, click **Quit JmRemote Hub** in the window or in the menu bar / tray menu.

Turn on **Start at login** at the bottom left if you want the hub to be ready whenever you use your computer.

## Pair your phone

You do this once for each device.

1. On the computer, open the JmRemote Hub window. It shows a QR code under **Pair a device**.
2. Scan the QR code with the phone's camera and open the link. If you cannot scan it, open the address shown in the hub window (for example `http://192.168.1.20:8765`) and enter the 8-character code shown next to the QR code.
3. The phone shows a 6-digit code, and a **Connection request** appears in the hub window. Check that both show the **same code**, then click **Approve** on the computer. Approve within a minute, or the request expires.

Leave **Remember this device** on to connect without the QR code next time.

A QR code works once and expires after 5 minutes. Click **Renew QR code** to get a new one.

## Add JmRemote to the Home Screen (recommended)

Once the connection works, we recommend adding JmRemote to your phone's Home Screen. You can then open it by tapping its icon. On iPhone and iPad it also opens full screen, without the address bar, which leaves more room for the controls.

**iPhone and iPad (Safari)**

1. On the JmRemote page, tap **•••** next to the address bar, then **Share**. In older iOS versions, tap the Share button in the toolbar.
2. Scroll down and tap **Add to Home Screen**.
3. Keep **Open as Web App** on and tap **Add**.
4. On the computer, click **Renew QR code** in the hub window to get a new code.
5. Open JmRemote from the Home Screen, tap **Take a photo of the QR code**, photograph the QR code in the hub window, and approve it once more. You can also enter the 8-character code shown next to the QR code instead. The Home Screen app keeps its own storage, separate from Safari, so it needs to be paired once.

**Android (Chrome)**

1. On the JmRemote page, tap **⋮** at the top right.
2. Tap **Add to Home screen**, then **Add**. It opens in Chrome, so you do not need to pair again.

## Control a plugin

1. Open a plugin in your DAW. It appears in the list on the phone with its name, track name and format (such as VST3). Plugins that were already open appear when the hub starts.
2. Tap it to open its controls.

Drag the handle on the right of an entry to change the order of the list, on the phone or in the hub window.

Changes made from the phone reach the DAW like changes made in the plugin window.

To look around without a computer, tap **Try Demo Mode** on the phone's first screen. The plugin list has the same button while no plugin is connected.

## Reconnecting

A remembered device connects by itself when you open the Home Screen icon, or the page in the browser. JmRemote Hub must be running. There is no QR code and nothing to approve.

You need to pair again when:

- **The computer's address has changed**, for example because you moved to another Wi-Fi network. The phone remembers a computer by its address. If this happens often on the same network, reserve a fixed IP address for the computer in your router's settings.
- The device was not used for 30 days.
- You clicked **Forget** for the device in the hub window.

The Home Screen icon opens the address the computer had when you added it. When the address changes, scan a new QR code to connect, and add the icon again.

**Devices** in the hub window lists the remembered devices and shows which ones are online. Click **Forget** to remove a device. If the device is connected, it is disconnected.

## What the Remote button shows

Each plugin has a **Remote** button at the top of its window. Click it to turn the remote off or on.

| Button | Meaning |
| --- | --- |
| **Remote: ON** | Connected to the hub. |
| **Remote: Auto** | JmRemote Hub was not found. The plugin connects by itself when you start the hub. |
| **Remote: Waiting** | The hub was found and the plugin is connecting. This also appears after you quit the hub, until it runs again. |
| **Remote: OFF** | You turned the remote off for this plugin. |

## Security and privacy

- **The browser says "Not secure".** The phone connects directly to your computer without encryption (HTTPS), so browsers show this warning.
- Nothing is sent to the internet, and no audio is sent to the phone.
- Someone on the same Wi-Fi could see the traffic between the phone and the computer. **Use JmRemote only on a private Wi-Fi you trust**, such as at home or in your studio. Do not use it on public Wi-Fi.
- No device can connect until you approve it on the computer.

## Troubleshooting

**The phone cannot open the page**
- Check that the phone is on the same Wi-Fi as the computer, not on mobile data or a guest network.
- Check that you allowed network access for JmRemote Hub (see [Set up JmRemote Hub](#set-up-jmremote-hub)).
- If the computer has more than one network connection, choose the one the phone uses under **Network** in the hub window. A VPN can also block the connection.

**The Home Screen icon does not open**
- Check that JmRemote Hub is running.
- The computer's address may have changed. See [Reconnecting](#reconnecting).

**The phone asks for the QR code again**
- The computer's address has probably changed. See [Reconnecting](#reconnecting).

**A plugin is not in the list**
- Look at the **Remote** button in the plugin window. If it says **OFF**, click it. If it says **Auto**, start JmRemote Hub.
- Check that the plugin's version supports JmRemote (see [What you can do](#what-you-can-do)).
- Check that the hub runs on the same computer as the DAW, under the same user account.

**The meters on the phone do not move**
- Some DAWs do not process audio while stopped. Start playback.

**GarageBand asks to lower its security settings**
- This is not caused by JmRemote. See "Using the plugin in GarageBand" in the README of [ZeroEQ](https://github.com/Jun-Murakami/ZeroEQ#using-the-plugin-in-garageband), [ZeroComp](https://github.com/Jun-Murakami/ZeroComp#using-the-plugin-in-garageband), [ZeroLimit](https://github.com/Jun-Murakami/ZeroLimit#using-the-plugin-in-garageband), [ZeroGate](https://github.com/Jun-Murakami/ZeroGate#using-the-plugin-in-garageband), [ZeroStrip](https://github.com/Jun-Murakami/ZeroStrip#using-the-plugin-in-garageband), [TinyVU](https://github.com/Jun-Murakami/TinyVU#using-the-plugin-in-garageband), [TestTone](https://github.com/Jun-Murakami/TestTone#using-the-plugin-in-garageband) or [MixCompare](https://github.com/Jun-Murakami/MixCompare#using-the-plugin-in-garageband).

## For developers

The design documents, the protocol and the build instructions are in [docs/](docs/README.md) (in Japanese).

## License

MIT License ([LICENSE](LICENSE)). The licenses of the third-party software in the hub are listed in the dialog that opens from **by Jun Murakami** at the top right of its window.
