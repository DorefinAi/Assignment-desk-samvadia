/** Files the editing software (sound waves, seek points) and Windows leave beside the footage: never a picture or a video,
 *  so the desk neither lists nor counts them. "clip.mp4.ewc2" is the sound wave of clip.mp4. */
const HELPER = /\.(ewc2|ese2|nomedia)$|(^|\/)(thumbs\.db|desktop\.ini|\.ds_store)$/i;
export const isHelperFile = (name: string) => HELPER.test(name);
